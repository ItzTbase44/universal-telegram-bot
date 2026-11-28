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
