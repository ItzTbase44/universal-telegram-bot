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

  // The welcome message's Rules button. The chat is checked against the callback data
  // so a button from one group cannot surface another group's rules.
  bot.callbackQuery(/^w:rules:(-?\d+)$/, async (ctx) => {
    const chatId = Number((ctx.match as RegExpMatchArray)[1]);
    if (!ctx.chat || ctx.chat.id !== chatId) {
      await ctx.answerCallbackQuery({ text: "This button does not belong to this chat." });
      return;
    }
    const group = await deps.groups.getGroup(chatId, "display");
    await ctx.answerCallbackQuery();
    if (!group || group.status !== "active" || group.rulesText.length === 0) {
      await ctx.reply("No rules are configured for this group yet.");
      return;
    }
    await ctx.reply(`📜 <b>Rules</b>\n\n${escapeHtml(group.rulesText)}`, { parse_mode: "HTML" });
  });
}
