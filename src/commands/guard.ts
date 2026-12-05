// NEXUS GUARD control center.
//
// Every line is read from the database. Where a capability is not operational it says so
// instead of showing a button that does nothing.
import type { Composer, Context } from "grammy/web";
import type { BotDeps } from "../types";
import { denyIfNotGroupStaff, escapeHtml } from "../ui/guard";
import { effectiveLevel, isExpired, transitionShield } from "../lib/shield-store";
import { newActionRef } from "../lib/journal";
import { isGroupType } from "../lib/telegram";
import { DEFAULT_RAID_THRESHOLDS } from "../modules/guard/raid";
import { decideShield } from "../modules/guard/shield";
import { modeDescription, parseSecurityMode, SECURITY_MODES, type SecurityMode } from "../modules/guard/mode";

const MODE_LABEL: Record<SecurityMode, string> = {
  OFF: "OFF",
  DETECTION: "DETECTION ONLY",
  SHADOW: "SHADOW",
  SUPERVISED: "SUPERVISED",
  ENFORCEMENT: "ENFORCEMENT",
};

async function incidents(deps: BotDeps, chatId: number): Promise<Array<{ action: string; at: string; detail: string }>> {
  try {
    const page = await (deps.systemEventsRead?.({ chatId, limit: 30 }) ?? Promise.resolve([]));
    return page.filter((row) => row.action.startsWith("guard.raid."));
  } catch {
    return [];
  }
}

export function registerGuardCommands(bot: Composer<Context>, deps: BotDeps): void {
  bot.command("guard", async (ctx) => {
    const chatId = ctx.chat?.id;
    if (!chatId || !isGroupType(ctx.chat?.type)) {
      await ctx.reply("🛡 /guard works inside a registered group. Add me to a group first.");
      return;
    }
    if (await denyIfNotGroupStaff(deps, ctx, "/guard")) return;

    const [mode, evidence, raidIncidents] = await Promise.all([
      deps.securityModes.get(chatId),
      deps.membership.joinsSince(chatId, Date.now() - DEFAULT_RAID_THRESHOLDS.windowSeconds * 1000),
      incidents(deps, chatId),
    ]);

    const shield = decideShield({ raid: { level: "none", joinsInWindow: evidence.joins.length, perMinute: 0, reason: "" }, spamHits: 0, floodHits: 0 });
    const storedShield = await deps.shieldStore.get(chatId);
    const shieldLevel = effectiveLevel(storedShield, Date.now());
    const evidenceLine =
      evidence.status === "ok"
        ? `${evidence.joins.length} joins in the last ${DEFAULT_RAID_THRESHOLDS.windowSeconds}s · ${evidence.sampled} records sampled`
        : evidence.status === "empty"
          ? "<b>no joins observed yet</b> — not a safety claim, only an absence of evidence"
          : "⚠️ <b>evidence store unavailable</b> — assessments disabled";

    const lines = [
      "🛡 <b>NEXUS GUARD</b>",
      "",
      `<b>Mode</b> ${MODE_LABEL[mode]} — <i>${escapeHtml(modeDescription(mode))}</i>`,
      `<b>Smart Shield</b> ${shieldLevel}${storedShield?.previousLevel ? ` <i>(from ${storedShield.previousLevel})</i>` : ""}`,
      storedShield && isExpired(storedShield, Date.now()) ? "<i>the stored shield expired and now reads NORMAL</i>" : "",
      storedShield?.evidence ? `<i>${escapeHtml(storedShield.evidence)}</i>` : "<i>no shield transition recorded</i>",
      storedShield?.expiresAt ? `expires ${escapeHtml(storedShield.expiresAt)}` : "",
      `assessed by the raid engine: ${shield.mode}`,
      "",
      "<b>Anti-raid</b>",
      `window ${DEFAULT_RAID_THRESHOLDS.windowSeconds}s · elevated at ${DEFAULT_RAID_THRESHOLDS.elevatedJoins} · critical at ${DEFAULT_RAID_THRESHOLDS.criticalJoins}`,
      evidenceLine,
      `raid incidents recorded: ${raidIncidents.length}`,
      "",
      "<b>Not operational</b>",
      "captcha restriction · night mode schedule · automatic enforcement",
      "<i>These need a consenting test account, a durable scheduler and the Phase 2 gate.</i>",
    ];

    await ctx.reply(lines.join("\n"), {
      parse_mode: "HTML",
      reply_markup: {
        inline_keyboard: [
          [{ text: "⚙️ Security mode", callback_data: "g:m" }],
          [{ text: "🛡 Smart Shield", callback_data: "g:sh" }],
          [{ text: "📜 Incidents", callback_data: "g:i" }],
        ],
      },
    }).catch(() => undefined);
  });

  bot.callbackQuery("g:sh", async (ctx) => {
    const chatId = ctx.chat?.id ?? ctx.callbackQuery.message?.chat.id;
    if (!chatId || !isGroupType(ctx.callbackQuery.message?.chat.type)) return ctx.answerCallbackQuery({ text: "Group only" }).catch(() => undefined);
    if (await denyIfNotGroupStaff(deps, ctx, "smart shield")) return;
    const stored = await deps.shieldStore.get(chatId);
    const level = effectiveLevel(stored, Date.now());
    await ctx.answerCallbackQuery().catch(() => undefined);
    await ctx.editMessageText(
      `🛡 <b>Smart Shield</b> — now ${level}\n\n` +
        (stored
          ? `previous ${stored.previousLevel ?? "—"} · since ${escapeHtml(stored.since)}\n` +
            `policy ${escapeHtml(stored.policy || "—")} · recovery ${escapeHtml(stored.recoveryStatus || "—")}\n` +
            (stored.evidence ? `<i>${escapeHtml(stored.evidence)}</i>` : "")
          : "<i>No transition stored yet.</i>") +
        "\n\n<i>Raising the shield records evidence and changes assessment posture. It does not punish anyone.</i>",
      {
        parse_mode: "HTML",
        reply_markup: {
          inline_keyboard: [
            ...(["NORMAL", "ELEVATED", "CRITICAL", "CUSTOM"] as const).map((l) => [
              { text: l === level ? `• ${l}` : l, callback_data: `g:sh:${l}` },
            ]),
            [{ text: "⬅️ Back", callback_data: "g:o" }],
          ],
        },
      },
    ).catch(() => undefined);
  });

  bot.callbackQuery(/^g:sh:(NORMAL|ELEVATED|CRITICAL|CUSTOM)$/, async (ctx) => {
    const chatId = ctx.chat?.id ?? ctx.callbackQuery.message?.chat.id;
    if (!chatId || !isGroupType(ctx.callbackQuery.message?.chat.type)) return ctx.answerCallbackQuery({ text: "Group only" }).catch(() => undefined);
    if (await denyIfNotGroupStaff(deps, ctx, "smart shield")) return;
    const level = ctx.match[1] as "NORMAL" | "ELEVATED" | "CRITICAL" | "CUSTOM";
    const current = await deps.shieldStore.get(chatId);
    const next = transitionShield(current, {
      level,
      evidence: `set by ${ctx.from.id} from the guard console`,
      policy: "manual",
      actorId: ctx.from.id,
      ttlMinutes: level === "NORMAL" ? 0 : 60,
    });
    next.chatId = chatId;
    const outcome = await deps.journal.run(
      {
        actionRef: newActionRef("g"),
        updateId: Number(ctx.update.update_id ?? 0),
        actorId: ctx.from.id,
        chatId,
        engine: "guard",
        actionType: "shield.transition",
        args: { from: current?.level ?? "NORMAL", to: level },
        risk: "material",
        authStatus: "group_staff",
        idempotencyKey: `shield:${chatId}:${level}:${next.since}`,
      },
      async () => {
        const written = await deps.shieldStore.apply(next);
        if (!written.ok) {
          const failure = new Error(written.error ?? "shield write failed");
          (failure as Error & { definite?: boolean }).definite = true;
          throw failure;
        }
        return true;
      },
    );
    const verified = outcome.ok ? await deps.shieldStore.verify(chatId, level) : false;
    await ctx.answerCallbackQuery({ text: verified ? `Shield ${level}` : "Shield not confirmed" }).catch(() => undefined);
    if (!verified) return;
    const stored = await deps.shieldStore.get(chatId);
    await ctx.editMessageText(
      `🛡 <b>Smart Shield</b> — now ${level}\n\n` +
        `previous ${stored?.previousLevel ?? "—"} · since ${escapeHtml(stored?.since ?? "")}\n` +
        (stored?.expiresAt ? `expires ${escapeHtml(stored.expiresAt)}\n` : "") +
        "\n<i>Stored and read back. No member action was taken.</i>",
      { parse_mode: "HTML" },
    ).catch(() => undefined);
  });

  bot.callbackQuery("g:m", async (ctx) => {
    const chatId = ctx.chat?.id ?? ctx.callbackQuery.message?.chat.id;
    if (!chatId || !isGroupType(ctx.callbackQuery.message?.chat.type)) return ctx.answerCallbackQuery({ text: "Group only" }).catch(() => undefined);
    if (await denyIfNotGroupStaff(deps, ctx, "security mode")) return;
    const current = await deps.securityModes.get(chatId);
    await ctx.answerCallbackQuery().catch(() => undefined);
    await ctx.editMessageText(
      `⚙️ <b>Security mode</b> — now ${MODE_LABEL[current]}\n\n` +
        SECURITY_MODES.map((m) => `· <b>${m}</b> — ${escapeHtml(modeDescription(m))}`).join("\n") +
        "\n\n<i>ENFORCEMENT is accepted as a setting but no automatic action exists yet, so nothing can be enforced by selecting it.</i>",
      {
        parse_mode: "HTML",
        reply_markup: {
          inline_keyboard: [
            ...SECURITY_MODES.map((m) => [{ text: m === current ? `• ${m}` : m, callback_data: `g:s:${m}` }]),
            [{ text: "⬅️ Back", callback_data: "g:o" }],
          ],
        },
      },
    ).catch(() => undefined);
  });

  bot.callbackQuery(/^g:s:(OFF|DETECTION|SHADOW|SUPERVISED|ENFORCEMENT)$/, async (ctx) => {
    const chatId = ctx.chat?.id ?? ctx.callbackQuery.message?.chat.id;
    if (!chatId || !isGroupType(ctx.callbackQuery.message?.chat.type)) return ctx.answerCallbackQuery({ text: "Group only" }).catch(() => undefined);
    if (await denyIfNotGroupStaff(deps, ctx, "security mode")) return;
    const mode = parseSecurityMode(ctx.match[1]);
    const saved = await deps.securityModes.set(chatId, mode, ctx.from?.id ?? null);
    await ctx.answerCallbackQuery({ text: saved ? `Mode set to ${mode}` : "Could not save the mode" }).catch(() => undefined);
    await ctx.editMessageText(
      saved
        ? `✅ Security mode is now <b>${MODE_LABEL[mode]}</b>.\n<i>${escapeHtml(modeDescription(mode))}</i>`
        : "⛔ The mode could not be saved. Nothing changed.",
      { parse_mode: "HTML", reply_markup: { inline_keyboard: [[{ text: "⬅️ Back", callback_data: "g:o" }]] } },
    ).catch(() => undefined);
  });

  bot.callbackQuery("g:i", async (ctx) => {
    const chatId = ctx.chat?.id ?? ctx.callbackQuery.message?.chat.id;
    if (!chatId || !isGroupType(ctx.callbackQuery.message?.chat.type)) return ctx.answerCallbackQuery({ text: "Group only" }).catch(() => undefined);
    if (await denyIfNotGroupStaff(deps, ctx, "incidents")) return;
    const rows = await incidents(deps, chatId);
    await ctx.answerCallbackQuery().catch(() => undefined);
    const body = rows.length === 0
      ? "No raid incidents recorded for this community."
      : rows.slice(0, 10).map((row) => `· ${escapeHtml(row.action)} — ${escapeHtml(row.detail)} (${escapeHtml(row.at)})`).join("\n");
    await ctx.editMessageText(`📜 <b>Security incidents</b>\n\n${body}`, {
      parse_mode: "HTML",
      reply_markup: { inline_keyboard: [[{ text: "⬅️ Back", callback_data: "g:o" }]] },
    }).catch(() => undefined);
  });

  bot.callbackQuery("g:o", async (ctx) => {
    await ctx.answerCallbackQuery().catch(() => undefined);
    const chatId = ctx.chat?.id ?? ctx.callbackQuery.message?.chat.id;
    if (!chatId || !isGroupType(ctx.callbackQuery.message?.chat.type)) return;
    const mode = await deps.securityModes.get(chatId);
    await ctx.editMessageText(
      `🛡 <b>NEXUS GUARD</b>\n\nMode ${MODE_LABEL[mode]} — <i>${escapeHtml(modeDescription(mode))}</i>\n\n<i>Send /guard for the full overview.</i>`,
      { parse_mode: "HTML", reply_markup: { inline_keyboard: [[{ text: "⚙️ Security mode", callback_data: "g:m" }], [{ text: "📜 Incidents", callback_data: "g:i" }]] } },
    ).catch(() => undefined);
  });
}
