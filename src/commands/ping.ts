import type { Composer, Context } from "grammy/web";
import { missingConfig } from "../config";
import type { BotDeps } from "../types";

const startedAt = Date.now();

export function registerPing(bot: Composer<Context>, deps: BotDeps): void {
  bot.command("ping", async (ctx) => {
    const began = Date.now();
    const missing = missingConfig(deps.config);
    await ctx.reply(
      [
        "pong",
        `Round trip: ${Date.now() - began} ms`,
        `Process uptime: ${Math.floor((Date.now() - startedAt) / 1000)} s`,
        `Runtime: ${deps.config.runtime}`,
        `Build: ${deps.build.version} (phase ${deps.build.phase})`,
        `Configuration: ${missing.length === 0 ? "complete" : `missing ${missing.join(", ")}`}`,
      ].join("\n"),
    );
  });
}
