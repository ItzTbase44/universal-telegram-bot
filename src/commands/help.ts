import type { Composer, Context } from "grammy/web";
import { isGroupType } from "../lib/telegram";
import { isOwner } from "../middleware/owner";
import type { BotDeps } from "../types";
import { COMMANDS } from "./catalog";

export function registerHelp(bot: Composer<Context>, deps: BotDeps): void {
  bot.command("help", async (ctx) => {
    const owner = isOwner(deps, ctx.from?.id);
    const inGroup = isGroupType(ctx.chat?.type);

    // Only list what this caller can actually use, in the chat they are in.
    const visible = COMMANDS.filter((spec) => {
      if (spec.scope === "owner") return owner && !inGroup;
      if (spec.scope === "group") return inGroup && (owner || !spec.ownerOnly);
      return true;
    });

    const lines = [
      "<b>IT'z GCM — commands</b>",
      "",
      ...visible.map((spec) => `/${spec.command} — ${spec.description}`),
    ];
    if (!inGroup && owner) lines.push("", "Open /panel for the control center.");
    if (inGroup) lines.push("", "Group configuration is managed by the bot owner.");
    await ctx.reply(lines.join("\n"), { parse_mode: "HTML" });
  });
}
