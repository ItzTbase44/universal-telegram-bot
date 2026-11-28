import type { MiddlewareFn } from "grammy/web";
import type { BotDeps } from "../types";
import { buildEvent, safeAudit } from "./audit";

export function isOwner(deps: BotDeps, userId: number | undefined): boolean {
  return userId !== undefined && deps.config.ownerIds.includes(userId);
}

/**
 * Gate for owner-only commands. With no owner configured every caller is denied,
 * so an unconfigured deployment cannot be claimed by a stranger.
 */
export function ownerOnly(deps: BotDeps): MiddlewareFn {
  return async (ctx, next) => {
    const userId = ctx.from?.id;
    if (isOwner(deps, userId)) {
      await next();
      return;
    }
    await safeAudit(
      deps,
      buildEvent(deps, {
        actorId: userId ?? null,
        actorUsername: ctx.from?.username ?? null,
        chatId: ctx.chat?.id ?? null,
        chatType: ctx.chat?.type ?? null,
        action: "owner_gate",
        outcome: "denied",
        detail: ctx.message?.text?.slice(0, 80),
      }),
    );
    await ctx.reply("That command is restricted to the bot owner.");
  };
}
