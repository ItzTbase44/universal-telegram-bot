import type { Composer, Context } from "grammy/web";
import { isOwner } from "../middleware/owner";
import type { BotDeps } from "../types";
import { openMainMenu } from "./nexus";

export function registerStart(bot: Composer<Context>, deps: BotDeps): void {
  bot.command("start", async (ctx) => {
    // A private /start is the front door: register the account and show the menu.
    if (ctx.chat?.type === "private") {
      await openMainMenu(deps, ctx, "start");
      return;
    }

    const userId = ctx.from?.id;
    const owner = isOwner(deps, userId);
    const lines = [
      "<b>IT'z GCM</b> — NEXUS INFINITY",
      `Build ${deps.build.version}, phase ${deps.build.phase}`,
      "",
      owner ? "Owner access confirmed." : "I am awake. Open a private chat for the full menu.",
    ];
    if (!owner) {
      lines.push("", `Your Telegram user ID: <code>${userId ?? "unknown"}</code>`);
    }
    await ctx.reply(lines.join("\n"), { parse_mode: "HTML" }).catch(() => undefined);
  });
}
