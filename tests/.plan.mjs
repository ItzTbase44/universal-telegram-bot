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
export {
  idempotencyKey,
  planAction
};
