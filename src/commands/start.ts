import type { Composer, Context } from "grammy/web";
import type { BotDeps } from "../types";
import { isOwner } from "../middleware/owner";

export function registerStart(bot: Composer<Context>, deps: BotDeps): void {
  bot.command("start", async (ctx) => {
    const userId = ctx.from?.id;
    const owner = isOwner(deps, userId);
    const lines = [
      "<b>IT'z Universal Telegram Super Bot</b>",
      `Build ${deps.build.version}, phase ${deps.build.phase}`,
      "",
      owner ? "Owner access confirmed." : "Guest access. Owner commands are locked.",
    ];

    if (!owner) {
      lines.push(
        "",
        `Your Telegram user ID: <code>${userId ?? "unknown"}</code>`,
        "Send that number to the bot owner so it can be added to the allowlist.",
      );
    }

    lines.push("", "Use /help to see the commands available right now.");
    await ctx.reply(lines.join("\n"), { parse_mode: "HTML" });
  });
}
