import type { Composer, Context } from "grammy/web";
import { isGroupType } from "../lib/telegram";
import { escapeHtml } from "../ui/guard";
import type { BotDeps } from "../types";

export function registerRules(bot: Composer<Context>, deps: BotDeps): void {
  bot.command("rules", async (ctx) => {
    if (!isGroupType(ctx.chat?.type)) {
      await ctx.reply("Send /rules inside a group to see its rules.");
      return;
    }
    const group = await deps.groups.getGroup(ctx.chat!.id, "display");
    if (!group) {
      await ctx.reply("This group is not registered with IT'z GCM yet.");
      return;
    }
    await ctx.reply(
      group.rulesText
        ? `📜 <b>Rules</b>\n\n${escapeHtml(group.rulesText)}`
        : "📜 No rules have been configured for this group yet.",
      { parse_mode: "HTML" },
    );
  });
}
