// Command menu synchronization, on demand.
//
// The menu is pushed at deploy time and here. It is never pushed from inside an update
// handler, because that would spend a Telegram call on every message.

import type { Composer, Context } from "grammy/web";
import type { BotDeps } from "../types";
import { denyIfNotOwner } from "../ui/guard";
import { applyCommandSync, planHash, readBackCommands, staleCommands, scopeKindFor } from "../lib/commands";

export function registerSyncCommand(bot: Composer<Context>, deps: BotDeps): void {
  bot.command("sync", async (ctx) => {
    if (await denyIfNotOwner(deps, ctx, "/sync")) return;
    await ctx.reply("⏳ Synchronizing the command menu with Telegram…");
    const results = await applyCommandSync(ctx.api as never, deps.config.ownerIds);
    const failed = results.filter((row) => !row.ok);
    const hash = planHash(deps.config.ownerIds);
    await deps.commandSync.record({
      scope: "all",
      language: "all",
      commandCount: results.reduce((total, row) => total + row.count, 0),
      hash,
      syncedAt: new Date().toISOString(),
      ok: failed.length === 0,
      detail: failed.length === 0 ? `${results.length} targets` : `${failed.length} failed`,
    });

    const readBack = await readBackCommands(ctx.api as never, deps.config.ownerIds);
    const defaultTarget = readBack.find((row) => row.target.scopeKey === "default" && row.target.language === "");
    const stale = defaultTarget ? staleCommands(defaultTarget.commands, scopeKindFor("default")) : [];

    const lines = [
      "✅ <b>COMMAND MENU SYNC</b>",
      "",
      `Targets pushed: <b>${results.length}</b> · failed <b>${failed.length}</b>`,
      `Default scope now holds: <b>${defaultTarget?.commands.length ?? 0}</b> commands`,
      `Stale commands found: <b>${stale.length}</b>${stale.length ? ` (${stale.join(", ")})` : ""}`,
      `Menu hash: <code>${hash}</code>`,
    ];
    if (failed.length > 0) {
      lines.push("", "Failures:");
      for (const row of failed.slice(0, 6)) {
        lines.push(`• ${row.target.label} ${row.target.language || "fallback"}: ${row.error}`);
      }
    }
    await ctx.reply(lines.join("\n"), { parse_mode: "HTML" });
  });
}
