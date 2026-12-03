// src/modules/moderation/duration.ts
var MINUTE_MS = 6e4;
var MAX_DURATION_MINUTES = 365 * 24 * 60;
function expiryFrom(minutes, now = Date.now()) {
  if (minutes <= 0) return "";
  return new Date(now + minutes * MINUTE_MS).toISOString();
}
function untilSeconds(minutes, now = Date.now()) {
  if (minutes <= 0) return 0;
  return Math.floor((now + minutes * MINUTE_MS) / 1e3);
}

// src/modules/moderation/plan.ts
function needsRestrict(action) {
  return action === "mute" || action === "unmute" || action === "kick" || action === "ban" || action === "unban";
}
function planAction(action, actor, target, ctx) {
  if (!actor.isOwner && !actor.isGroupAdmin) {
    return { decision: "deny", reason: "only the bot owner or a group administrator may moderate" };
  }
  if (actor.id === target.id) {
    return { decision: "deny", reason: "you cannot target yourself" };
  }
  if (target.isBot) {
    return { decision: "deny", reason: "the bot will not moderate another bot" };
  }
  if (target.isOwner) {
    return { decision: "deny", reason: "the bot owner is protected" };
  }
  if (target.isGroupAdmin === null) {
    return { decision: "deny", reason: "the target could not be verified with Telegram" };
  }
  if (target.isGroupAdmin && !(actor.isOwner && ctx.force)) {
    return { decision: "deny", reason: "group administrators are protected" };
  }
  if (!ctx.groupRegistered) {
    return { decision: "deny", reason: "this group is not registered" };
  }
  if (ctx.moderationMode === "off") {
    return { decision: "deny", reason: "moderation is off for this group" };
  }
  if (!ctx.optIn) {
    return { decision: "deny", reason: "enforcement is not enabled for this group" };
  }
  if (needsRestrict(action) && !ctx.botCanRestrict) {
    return { decision: "deny", reason: "the bot lacks the restrict members permission" };
  }
  if (action === "delete" && !ctx.botCanDelete) {
    return { decision: "deny", reason: "the bot lacks the delete messages permission" };
  }
  if (ctx.moderationMode === "dry") {
    return { decision: "dry", reason: "dry run: planned but not executed" };
  }
  return { decision: "allow", reason: "permitted" };
}
function idempotencyKey(chatId, targetId, action, updateId) {
  return `${chatId}:${targetId}:${action}:${updateId}`;
}

// src/modules/moderation/executor.ts
function isStaffStatus(status) {
  return status === "administrator" || status === "creator";
}
var inFlight = /* @__PURE__ */ new Set();
async function executeModeration(api, deps, intent) {
  const key = idempotencyKey(intent.chatId, intent.targetId, intent.action, intent.updateId);
  if (inFlight.has(key)) {
    return { outcome: "duplicate", reason: "this action is already running for this update", telegramOk: false };
  }
  inFlight.add(key);
  try {
    return await runGuarded(api, deps, intent, key);
  } finally {
    inFlight.delete(key);
  }
}
async function runGuarded(api, deps, intent, key) {
  const already = await deps.moderationLog.alreadyDone(key);
  if (already) {
    return { outcome: "duplicate", reason: "this action was already executed for this update", telegramOk: false };
  }
  const group = await deps.groups.getGroupForAction(intent.chatId);
  let botInfo;
  let actorInfo;
  let targetInfo;
  try {
    [botInfo, actorInfo, targetInfo] = await Promise.all([
      api.getChatMember(intent.chatId, intent.botId),
      api.getChatMember(intent.chatId, intent.actorId),
      api.getChatMember(intent.chatId, intent.targetId)
    ]);
  } catch (error) {
    const reason = `could not verify members with Telegram: ${String(error).slice(0, 100)}`;
    await record(deps, intent, key, "denied", reason, 0, false, "");
    return { outcome: "denied", reason, telegramOk: false };
  }
  const plan = planAction(
    intent.action,
    { id: intent.actorId, isOwner: deps.ownerIds.includes(intent.actorId), isGroupAdmin: isStaffStatus(actorInfo.status) },
    {
      id: intent.targetId,
      isBot: targetInfo.isBot === true || intent.targetId === intent.botId,
      isOwner: deps.ownerIds.includes(intent.targetId),
      isGroupAdmin: isStaffStatus(targetInfo.status)
    },
    {
      groupRegistered: group !== null,
      moderationMode: group?.moderationMode ?? "off",
      optIn: group?.enforcementEnabled === true,
      botCanRestrict: botInfo.canRestrict === true,
      botCanDelete: botInfo.canDelete === true,
      force: intent.force
    }
  );
  if (plan.decision === "deny") {
    await record(deps, intent, key, "denied", plan.reason, 0, false, "");
    return { outcome: "denied", reason: plan.reason, telegramOk: false };
  }
  if (plan.decision === "dry") {
    await record(deps, intent, key, "dry", plan.reason, intent.durationMinutes, false, "");
    return { outcome: "dry", reason: plan.reason, telegramOk: false };
  }
  const until = untilSeconds(intent.durationMinutes);
  try {
    switch (intent.action) {
      case "delete":
        if (intent.messageId === null) {
          throw new Error("no message to delete");
        }
        await api.deleteMessage(intent.chatId, intent.messageId);
        break;
      case "mute":
        await api.restrictChatMember(intent.chatId, intent.targetId, until);
        break;
      case "unmute":
        await api.restrictChatMember(intent.chatId, intent.targetId, 0);
        break;
      case "ban":
        await api.banChatMember(intent.chatId, intent.targetId, until);
        break;
      case "kick":
        await api.banChatMember(intent.chatId, intent.targetId, 0);
        await api.unbanChatMember(intent.chatId, intent.targetId);
        break;
      case "unban":
        await api.unbanChatMember(intent.chatId, intent.targetId);
        break;
      default:
        throw new Error(`unsupported action ${String(intent.action)}`);
    }
  } catch (error) {
    const message = String(error).slice(0, 160);
    await record(deps, intent, key, "error", `telegram rejected the action: ${message}`, intent.durationMinutes, false, message);
    return { outcome: "error", reason: message, telegramOk: false };
  }
  const eventId = await record(
    deps,
    intent,
    key,
    "allowed",
    intent.reason,
    intent.durationMinutes,
    true,
    ""
  );
  if (intent.action === "mute" || intent.action === "ban") {
    await deps.restrictions.create({
      chatId: intent.chatId,
      userId: intent.targetId,
      kind: intent.action,
      reason: intent.reason,
      actorId: intent.actorId,
      expiresAt: expiryFrom(intent.durationMinutes),
      eventId: eventId ?? ""
    });
  }
  if (intent.action === "unmute" || intent.action === "unban") {
    const current = await deps.restrictions.active(intent.chatId, intent.targetId);
    if (current) await deps.restrictions.close(current.id, "lifted", intent.actorId);
  }
  return { outcome: "allowed", reason: intent.reason, telegramOk: true };
}
async function record(deps, intent, key, outcome, reason, durationMinutes, telegramOk, telegramError) {
  const id = await deps.moderationLog.record({
    chatId: intent.chatId,
    actorId: intent.actorId,
    targetId: intent.targetId,
    action: intent.action,
    outcome,
    reason,
    durationMinutes,
    expiresAt: expiryFrom(durationMinutes),
    updateId: intent.updateId,
    idempotencyKey: key,
    telegramOk,
    telegramError,
    at: (/* @__PURE__ */ new Date()).toISOString()
  });
  deps.log.info("moderation", {
    chat_id: intent.chatId,
    target_id: intent.targetId,
    action: intent.action,
    outcome
  });
  return id;
}
async function sweepExpired(api, deps, now = Date.now()) {
  const nowIso = new Date(now).toISOString();
  const due = await deps.restrictions.dueForExpiry(nowIso);
  let lifted = 0;
  let failed = 0;
  for (const restriction of due) {
    try {
      if (restriction.kind === "mute") {
        await api.restrictChatMember(restriction.chatId, restriction.userId, 0);
      } else {
        await api.unbanChatMember(restriction.chatId, restriction.userId);
      }
      const closed = await deps.restrictions.close(restriction.id, "expired", null);
      if (closed) lifted += 1;
      else failed += 1;
    } catch {
      failed += 1;
    }
  }
  return { lifted, failed };
}
export {
  executeModeration,
  sweepExpired
};
