// Reliability Center.
//
// Every number here is read from the database or from this isolate's counters. Counters are
// labelled as per-instance because they reset when the instance is recycled, and presenting
// them as global history would be a lie.

import type { Composer, Context } from "grammy/web";
import type { BotDeps } from "../types";
import { denyIfNotOwner, escapeHtml } from "../ui/guard";
import { readBackCommands, planHash, staleCommands } from "../lib/commands";
import { FEATURES, countByStatus, statusFor, STATUS_ORDER } from "../features/registry";

/** Counts come from the recorded status of every registered feature, never from a guess. */
function capabilitySummary(): string {
  const counts = countByStatus(FEATURES.map((f) => f.key));
  const parts = STATUS_ORDER.filter((s) => counts[s] > 0).map((s) => `${s.toLowerCase()} ${counts[s]}`);
  return `${FEATURES.length} features · ${parts.join(" · ")}`;
}

export function registerReliabilityCommand(bot: Composer<Context>, deps: BotDeps): void {
  bot.command("reliability", async (ctx) => {
    if (await denyIfNotOwner(deps, ctx, "/reliability")) return;

    const [counts, stamp, groups, channels, orphans] = await Promise.all([
      deps.journal.store.counts(),
      deps.commandSync.last(),
      deps.groups.listGroups(200),
      deps.channels.list(200),
      deps.configVersions.orphans(50),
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
      "<b>Capabilities</b>",
      capabilitySummary(),
      "",
      "<b>Configuration integrity</b>",
      `snapshots owned by no community: ${orphans.length}` +
        (orphans.length > 0 ? " · quarantined, never a rollback target" : ""),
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
          [{ text: "📋 Capability matrix", callback_data: "rel:c" }],
          ...(orphans.length > 0
            ? [[{ text: "🧹 Quarantine orphan snapshots", callback_data: "rel:q" }]]
            : []),
          [{ text: "🩺 Health", callback_data: "nx:health" }],
        ],
      },
    }).catch(() => undefined);
  });

  // Marks snapshots that belong to no community. Idempotent, audited, and it never deletes or
  // reassigns anything: nothing in the data can prove which chat wrote a chat-id-zero row.
  bot.callbackQuery("rel:q", async (ctx) => {
    if (await denyIfNotOwner(deps, ctx, "quarantine snapshots")) return;

    const rows = await deps.configVersions.orphans(50);
    let quarantined = 0;
    let already = 0;
    for (const row of rows) {
      if (String(row.reason ?? "").startsWith("quarantined:")) {
        already += 1;
        continue;
      }
      if (await deps.configVersions.quarantineOrphan(String(row.id))) quarantined += 1;
    }

    await deps.systemEvents({
      kind: "system",
      actorId: ctx.from?.id ?? null,
      chatId: null,
      action: "snapshot.quarantine",
      outcome: "allowed",
      detail: `quarantined ${quarantined}, already ${already}, total ${rows.length}`,
    }).catch(() => undefined);

    await ctx.answerCallbackQuery({
      text: `${quarantined} quarantined, ${already} already`,
    }).catch(() => undefined);
    await ctx.reply(
      `🧹 <b>Snapshot quarantine</b>\n` +
        `newly quarantined ${quarantined} · already quarantined ${already} · affected ${rows.length}\n` +
        "<i>Records are kept and marked. None was reassigned to a community, because the data cannot prove ownership.</i>",
      { parse_mode: "HTML" },
    ).catch(() => undefined);
  });

  bot.callbackQuery("rel:c", async (ctx) => {
    if (await denyIfNotOwner(deps, ctx, "capability matrix")) return;
    const lines = ["📋 <b>CAPABILITY MATRIX</b>", ""];
    for (const status of STATUS_ORDER) {
      const rows = FEATURES.filter((f) => statusFor(f.key).status === status);
      if (rows.length === 0) continue;
      lines.push(`<b>${status}</b>`);
      for (const row of rows) lines.push(`· ${escapeHtml(row.name)} — <i>${escapeHtml(statusFor(row.key).note)}</i>`);
      lines.push("");
    }
    lines.push("<i>Status is evidence-based. A feature is only LIVE_VERIFIED after it answered real Telegram traffic.</i>");
    await ctx.answerCallbackQuery().catch(() => undefined);
    await ctx.reply(lines.join("\n"), { parse_mode: "HTML" }).catch(() => undefined);
  });
}
