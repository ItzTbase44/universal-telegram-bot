import type { Context } from "grammy/web";
import { isOwner } from "../middleware/owner";
import type { BotDeps } from "../types";

/** Returns true when the caller was refused. Denials are audited, replies are best effort. */
export async function denyIfNotOwner(
  deps: BotDeps,
  ctx: Context,
  label: string,
): Promise<boolean> {
  if (isOwner(deps, ctx.from?.id)) return false;
  await ctx.reply("🔒 This command is restricted to the bot owner.").catch(() => undefined);
  void deps.moderationAudit({
    chatId: ctx.chat?.id ?? null,
    actorId: ctx.from?.id ?? null,
    targetId: null,
    action: `denied:${label}`,
    outcome: "denied",
    dryRun: true,
    reason: "not owner",
  });
  return true;
}

export function escapeHtml(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

/**
 * Owner or a real Telegram administrator of the current chat. Fails closed: if the
 * member lookup fails, the caller is refused. Anonymous admins and channel senders
 * are refused outright because their sender identity is not a person.
 */
export async function denyIfNotGroupStaff(
  deps: BotDeps,
  ctx: Context,
  label: string,
): Promise<boolean> {
  const actor = ctx.from;
  if (!actor || actor.is_bot) {
    await ctx
      .reply("Anonymous and channel senders cannot use this command.")
      .catch(() => undefined);
    return true;
  }
  if (isOwner(deps, actor.id)) return false;

  const chatId = ctx.chat?.id;
  let allowed = false;
  if (chatId !== undefined) {
    try {
      const member = await ctx.api.getChatMember(chatId, actor.id);
      allowed = member.status === "administrator" || member.status === "creator";
    } catch {
      allowed = false;
    }
  }
  if (allowed) return false;

  await ctx
    .reply("🔒 Only the bot owner or a group administrator can do that.")
    .catch(() => undefined);
  void deps.moderationAudit({
    chatId: chatId ?? null,
    actorId: actor.id,
    targetId: null,
    action: `denied:${label}`,
    outcome: "denied",
    dryRun: true,
    reason: "not owner or group admin",
  });
  return true;
}
