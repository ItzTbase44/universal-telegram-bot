import type { Composer, Context } from "grammy/web";
import { chatKind, userRef } from "../lib/telegram";
import type { BotDeps } from "../types";

export function registerId(bot: Composer<Context>, deps: BotDeps): void {
  bot.command("id", async (ctx) => {
    const chat = ctx.chat;
    const thread = ctx.message?.message_thread_id;
    const lines = [
      `User: ${userRef(ctx.from?.id, ctx.from?.username)}`,
      `Chat: <code>${chat?.id ?? "unknown"}</code> (${chat ? chatKind(chat.type) : "unknown"})`,
    ];
    if (thread !== undefined) lines.push(`Topic: <code>${thread}</code>`);
    if (chat && chatKind(chat.type) !== "private" && "title" in chat && chat.title) {
      lines.push(`Title: ${chat.title}`);
    }
    await ctx.reply(lines.join("\n"), { parse_mode: "HTML" });
    deps.log.info("id command served", { chat_id: chat?.id ?? null });
  });
}
