import type { Composer, Context } from "grammy/web";
import { FEATURES } from "../features/registry";
import { isOwner } from "../middleware/owner";
import type { BotDeps } from "../types";
import { COMMANDS } from "./catalog";

export function registerHelp(bot: Composer<Context>, deps: BotDeps): void {
  bot.command("help", async (ctx) => {
    const owner = isOwner(deps, ctx.from?.id);
    const visible = COMMANDS.filter((spec) => owner || !spec.ownerOnly);
    const commandLines = visible.map((spec) => `/${spec.command} - ${spec.description}`);
    const live = FEATURES.filter((feature) => feature.implemented).length;

    const lines = [
      "<b>Commands</b>",
      ...commandLines,
      "",
      "<b>Modules</b>",
      `${live} of ${FEATURES.length} feature modules are live.`,
      owner ? "Use /status for the per-module breakdown." : "Owner access unlocks /status.",
    ];
    await ctx.reply(lines.join("\n"), { parse_mode: "HTML" });
  });

  bot.command("status", async (ctx) => {
    const rows = FEATURES.map(
      (feature) =>
        `${feature.implemented ? "live" : `phase ${feature.phase}`}  ${feature.name}`,
    );
    await ctx.reply(
      ["<b>Module status</b>", `<pre>${rows.join("\n")}</pre>`, "", "Phase 1 covers the runtime, owner gate and audit trail."].join("\n"),
      { parse_mode: "HTML" },
    );
  });
}
