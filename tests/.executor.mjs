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

// src/lib/journal.ts
function classifyFailure(error) {
  if (error?.definite === true) return "FAILED";
  const message = String(
    error?.description ?? error?.message ?? error ?? ""
  ).toLowerCase();
  if (!message) return "UNCERTAIN";
  const definite = [
    "bad request",
    "not enough rights",
    "chat not found",
    "user not found",
    "message to edit not found",
    "message can't be deleted",
    "forbidden",
    "bot was blocked",
    "have no rights",
    "not a member",
    "topic_closed",
    "topic closed",
    "chat_write_forbidden",
    "message is too long",
    "too many requests",
    "never started the bot",
    "is not a registered user"
  ];
  if (definite.some((needle) => message.includes(needle))) return "FAILED";
  const uncertain = [
    "timeout",
    "timed out",
    "aborted",
    "etimedout",
    "econnreset",
    "socket",
    "network",
    "fetch failed",
    "internal server error",
    "bad gateway",
    "gateway timeout",
    "service unavailable",
    "502",
    "503",
    "504"
  ];
  if (uncertain.some((needle) => message.includes(needle))) return "UNCERTAIN";
  return "UNCERTAIN";
}
function newActionRef(prefix, now = Date.now(), random = Math.random()) {
  const time = now.toString(36).slice(-6);
  const noise = Math.floor(random * 46656).toString(36).padStart(3, "0");
  return `${prefix}${time}${noise}`.slice(0, 16);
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
  const execute = async () => {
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
    return { ok: true };
  };
  const journalled = deps.journal ? await deps.journal.run(
    {
      actionRef: newActionRef("m"),
      updateId: intent.updateId,
      actorId: intent.actorId,
      chatId: intent.chatId,
      engine: "moderation",
      actionType: `member.${String(intent.action)}`,
      args: { target: intent.targetId, minutes: intent.durationMinutes, message: intent.messageId },
      risk: intent.action === "delete" ? "irreversible" : "material",
      authStatus: "telegram_administrator",
      idempotencyKey: `moderation:${key}`
    },
    execute
  ) : await execute().then(
    (value) => ({ ok: true, state: "COMPLETED", value, actionRef: "" }),
    (error) => ({
      ok: false,
      state: classifyFailure(error),
      error: String(error?.description ?? error),
      actionRef: ""
    })
  );
  if (!journalled.ok) {
    const message = String(journalled.error).slice(0, 160);
    const uncertain = journalled.state === "UNCERTAIN" || journalled.state === "REFUSED";
    await record(
      deps,
      intent,
      key,
      "error",
      uncertain ? `outcome unknown, not retried: ${message}` : `telegram rejected the action: ${message}`,
      intent.durationMinutes,
      false,
      message
    );
    return {
      outcome: "error",
      reason: uncertain ? `outcome unknown, not retried: ${message}` : message,
      telegramOk: false
    };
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
