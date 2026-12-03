// Reliability Center.
//
// Every number here is read from the database or from this isolate's counters. Counters are
// labelled as per-instance because they reset when the instance is recycled, and presenting
// them as global history would be a lie.

import type { Composer, Context } from "grammy/web";
import type { BotDeps } from "../types";
import { denyIfNotOwner, escapeHtml } from "../ui/guard";
import { readBackCommands, planHash, staleCommands } from "../lib/commands";

export function registerReliabilityCommand(bot: Composer<Context>, deps: BotDeps): void {
  bot.command("reliability", async (ctx) => {
    if (await denyIfNotOwner(deps, ctx, "/reliability")) return;

    const [counts, stamp, groups, channels] = await Promise.all([
      deps.journal.store.counts(),
      deps.commandSync.last(),
      deps.groups.listGroups(200),
      deps.channels.list(200),
    ]);

    const activeGroups = groups.filter((row) => row.status === "active").length;
    const activeChannels = channels.filter((row) => row.status === "active").length;
    const missingPermissions =
      groups.filter((row) => row.permissionsOk === false).length +
      channels.filter((row) => row.permissionsOk === false).length;

    let menuState = "never synchronized";
    try {
      const readBack = await readBackCommands(ctx.api as never, deps.config.ownerIds);
      const target = readBack.find((row) => row.target.scopeKey === "default" && row.target.language === "");
      const stale = target ? staleCommands(target.commands, "private") : [];
      menuState = `${target?.commands.length ?? 0} commands, ${stale.length} stale`;
    } catch {
      menuState = "could not be read back";
    }

    const counters = deps.counters;
    const lines = [
      "🩺 <b>RELIABILITY CENTER</b>",
      "",
      `<b>Build</b> ${escapeHtml(deps.build.version)} · phase ${deps.build.phase}`,
      "",
      "<b>This instance</b> <i>(resets on cold start)</i>",
      `received ${counters.received} · claimed ${counters.claimed} · duplicates ${counters.duplicates}`,
      `refused ${counters.refused} · handler failures ${counters.handlerFailures}`,
      "",
      "<b>Action journal</b>",
      `pending ${counts.PENDING + counts.AUTHORIZED + counts.EXECUTING} · completed ${counts.COMPLETED}`,
      `failed ${counts.FAILED} · uncertain ${counts.UNCERTAIN} · cancelled ${counts.CANCELLED}`,
      "",
      "<b>Communities</b>",
      `groups ${groups.length} (${activeGroups} active) · channels ${channels.length} (${activeChannels} active)`,
      `missing permissions: ${missingPermissions}`,
      "",
      "<b>Command menu</b>",
      stamp
        ? `last sync ${escapeHtml(stamp.syncedAt)} · ${stamp.ok ? "ok" : "failed"} · hash ${escapeHtml(stamp.hash)}`
        : "no sync recorded",
      `Telegram holds: ${escapeHtml(menuState)} · expected hash ${escapeHtml(planHash(deps.config.ownerIds))}`,
      "",
      "<i>/actions · /sync · /health</i>",
    ];

    await ctx.reply(lines.join("\n"), {
      parse_mode: "HTML",
      reply_markup: {
        inline_keyboard: [
          [{ text: "🗂 Actions", callback_data: "a:l:recent" }],
          [{ text: "🩺 Health", callback_data: "nx:health" }],
        ],
      },
    }).catch(() => undefined);
  });
}
