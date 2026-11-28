// The moderation decision. Pure, synchronous and fully testable without Telegram.
//
// Every check here fails closed: an unknown answer denies. The order matters, because
// the most protective rules must win even when a weaker rule would allow.

export type ModerationAction = "delete" | "mute" | "unmute" | "kick" | "ban" | "unban";

export interface Actor {
  id: number;
  isOwner: boolean;
  isGroupAdmin: boolean;
}

export interface Target {
  id: number;
  isBot: boolean;
  isOwner: boolean;
  /** null means Telegram could not confirm the status, so the target is unverified. */
  isGroupAdmin: boolean | null;
}

export interface ModerationContext {
  groupRegistered: boolean;
  moderationMode: "off" | "dry" | "active";
  /** Explicit per-group opt-in. Required alongside active mode. */
  optIn: boolean;
  botCanRestrict: boolean;
  botCanDelete: boolean;
  /** Owner-only override of the administrator protection. */
  force: boolean;
}

export type Decision = "allow" | "dry" | "deny";

export interface Plan {
  decision: Decision;
  reason: string;
}

function needsRestrict(action: ModerationAction): boolean {
  return action === "mute" || action === "unmute" || action === "kick" || action === "ban" || action === "unban";
}

export function planAction(
  action: ModerationAction,
  actor: Actor,
  target: Target,
  ctx: ModerationContext,
): Plan {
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

/**
 * Stable key for one action against one target for one update. A repeat of the same
 * key is never executed twice, so a retried update cannot moderate someone again.
 */
export function idempotencyKey(
  chatId: number,
  targetId: number,
  action: ModerationAction,
  updateId: number,
): string {
  return `${chatId}:${targetId}:${action}:${updateId}`;
}
