// Interactive DNA menus.
//
// The same rules as the text commands: a live Telegram administrator check on every press,
// rollback writes a new version instead of destroying history, and nothing claims that a
// configuration restore can bring back deleted messages.

import type { Composer, Context } from "grammy/web";
import type { BotDeps } from "../types";
import { escapeHtml } from "../ui/guard";
import {
  DNA_TO_COLUMN,
  compareDna,
  dnaFromGroup,
  parseDna,
  renderDifferences,
  type Dna,
} from "../lib/dna";
import { performRollback } from "../lib/rollback";
import type { RollbackStage } from "../lib/rollback";

function isAdminStatus(status: unknown): boolean {
  const value = String(status ?? "");
  return value === "administrator" || value === "creator";
}

export function registerDnaCallbacks(bot: Composer<Context>, deps: BotDeps): void {
  /** Reads one stored version through the history list, the path already proven in production. */
  async function versionRow(chatId: number, version: number) {
    const rows = await deps.configVersions.history(chatId, 50);
    return rows.find((row) => Number(row.version) === version) ?? null;
  }

  /** A sanitized record of exactly how far a rollback got before it stopped. */
  async function traceFailure(
    ctx: Context,
    deps: BotDeps,
    chatId: number,
    version: number,
    stage: RollbackStage | "thrown",
    detail: string,
  ): Promise<void> {
    await deps.systemEvents({
      kind: "system",
      actorId: ctx.from?.id ?? null,
      chatId,
      action: "dna.rollback.fail",
      outcome: "error",
      detail: `v${version} stage=${stage} ${detail}`.slice(0, 240),
    }).catch(() => undefined);
  }

  async function guard(ctx: Context, chatId: number): Promise<boolean> {
    try {
      const member = await ctx.api.getChatMember(chatId, ctx.from!.id);
      if (isAdminStatus((member as unknown as Record<string, unknown>).status)) return true;
    } catch {
      // Unreadable membership is a refusal.
    }
    await ctx.answerCallbackQuery({ text: "Administrators of that community only.", show_alert: true }).catch(() => undefined);
    return false;
  }

  bot.callbackQuery(/^d:h:(-?\d+)$/, async (ctx) => {
    const chatId = Number((ctx.match as RegExpMatchArray)[1]);
    if (!(await guard(ctx, chatId))) return;
    const group = await deps.groups.getGroup(chatId);
    if (!group) {
      await ctx.answerCallbackQuery({ text: "Community not registered.", show_alert: true }).catch(() => undefined);
      return;
    }
    const rows = await deps.configVersions.history(chatId, 5);
    await ctx.answerCallbackQuery().catch(() => undefined);
    if (rows.length === 0) {
      await ctx
        .editMessageText("🧬 <b>Configuration history</b>\n\n<i>No snapshots stored yet.</i>", {
          parse_mode: "HTML",
          reply_markup: { inline_keyboard: [[{ text: "⬅️ Back", callback_data: `d:s:${chatId}` }]] },
        })
        .catch(() => undefined);
      return;
    }
    const keyboard = rows.map((row) => {
      const dna = parseDna(row.config) ?? {};
      return [
        { text: `👁 v${row.version}`, callback_data: `d:v:${chatId}:${row.version}` },
        { text: `⏪ v${row.version}`, callback_data: `d:r:${chatId}:${row.version}` },
      ];
    });
    keyboard.push([{ text: "⬅️ Back", callback_data: `d:s:${chatId}` }]);
    await ctx
      .editMessageText(
        `🧬 <b>Configuration history</b> — ${escapeHtml(group.title)}\n` +
          `Current: <b>v${group.configVersion}</b>\n\n` +
          rows
            .map((row) => `v${row.version} · ${String(row.at ?? "").slice(0, 16).replace("T", " ")} · ${escapeHtml(row.reason || "change")}`)
            .join("\n") +
          "\n\n<i>👁 view · ⏪ restore (writes a new version)</i>",
        { parse_mode: "HTML", reply_markup: { inline_keyboard: keyboard } },
      )
      .catch(() => undefined);
  });

  bot.callbackQuery(/^d:s:(-?\d+)$/, async (ctx) => {
    const chatId = Number((ctx.match as RegExpMatchArray)[1]);
    if (!(await guard(ctx, chatId))) return;
    const group = await deps.groups.getGroup(chatId);
    if (!group) return;
    await ctx.answerCallbackQuery().catch(() => undefined);
    await ctx
      .editMessageText(
        `🧬 <b>COMMUNITY DNA</b> — ${escapeHtml(group.title)}\n\n` +
          `Config version: <b>${group.configVersion}</b>\n` +
          `Language: ${escapeHtml(group.language)} · Dry run: ${group.dryRun ? "on" : "off"}\n` +
          `Anti-spam: ${escapeHtml(group.antispamMode)} · Filters: ${escapeHtml(group.filterMode)}\n` +
          `Welcome: ${group.welcomeEnabled ? "on" : "off"} · Goodbye: ${group.goodbyeEnabled ? "on" : "off"}`,
        {
          parse_mode: "HTML",
          reply_markup: {
            inline_keyboard: [
              [{ text: "🕓 History", callback_data: `d:h:${chatId}` }],
              [{ text: "📤 Export", callback_data: `d:e:${chatId}` }],
            ],
          },
        },
      )
      .catch(() => undefined);
  });

  bot.callbackQuery(/^d:e:(-?\d+)$/, async (ctx) => {
    const chatId = Number((ctx.match as RegExpMatchArray)[1]);
    if (!(await guard(ctx, chatId))) return;
    const group = await deps.groups.getGroup(chatId);
    if (!group) return;
    const dna = dnaFromGroup(group as unknown as Record<string, unknown>);
    await ctx.answerCallbackQuery().catch(() => undefined);
    await ctx
      .reply(
        `🧬 <b>Export</b> (no secrets)\n<pre>${escapeHtml(JSON.stringify({ chat_id: chatId, version: group.configVersion, settings: dna }))}</pre>`,
        { parse_mode: "HTML" },
      )
      .catch(() => undefined);
  });

  bot.callbackQuery(/^d:v:(-?\d+):(\d+)$/, async (ctx) => {
    const match = ctx.match as RegExpMatchArray;
    const chatId = Number(match[1]);
    const version = Number(match[2]);
    if (!(await guard(ctx, chatId))) return;
    const row = await versionRow(chatId, version);
    await ctx.answerCallbackQuery().catch(() => undefined);
    if (!row) {
      await ctx.editMessageText("That version is not stored.", {
        reply_markup: { inline_keyboard: [[{ text: "⬅️ Back", callback_data: `d:h:${chatId}` }]] },
      }).catch(() => undefined);
      return;
    }
    const dna = parseDna(row.config) ?? {};
    const lines = [
      `🧬 <b>Version ${version}</b>`,
      "",
      ...Object.entries(dna)
        .filter(([, value]) => typeof value !== "object")
        .slice(0, 18)
        .map(([field, value]) => `• ${escapeHtml(field)}: <code>${escapeHtml(String(value).slice(0, 60))}</code>`),
    ];
    await ctx
      .editMessageText(lines.join("\n"), {
        parse_mode: "HTML",
        reply_markup: {
          inline_keyboard: [
            [{ text: `⏪ Restore v${version}`, callback_data: `d:r:${chatId}:${version}` }],
            [{ text: "⬅️ Back", callback_data: `d:h:${chatId}` }],
          ],
        },
      })
      .catch(() => undefined);
  });

  // Step one of a rollback: show the difference and ask for a second press.
  bot.callbackQuery(/^d:r:(-?\d+):(\d+)$/, async (ctx) => {
    const match = ctx.match as RegExpMatchArray;
    const chatId = Number(match[1]);
    const version = Number(match[2]);
    if (!(await guard(ctx, chatId))) return;
    const group = await deps.groups.getGroup(chatId);
    const row = await versionRow(chatId, version);
    if (!group || !row) {
      await ctx.answerCallbackQuery({ text: "Version not found.", show_alert: true }).catch(() => undefined);
      return;
    }
    const target = parseDna(row.config);
    if (!target) {
      await ctx.answerCallbackQuery({ text: "That snapshot is unreadable.", show_alert: true }).catch(() => undefined);
      return;
    }
    const current = dnaFromGroup(group as unknown as Record<string, unknown>);
    const differences = compareDna(current, target as Dna);
    await ctx.answerCallbackQuery().catch(() => undefined);
    await ctx
      .editMessageText(
        `🧬 <b>Rollback preview</b>\n${escapeHtml(group.title)} · current v${group.configVersion} → v${version}\n\n` +
          (differences.length === 0 ? "No differences." : renderDifferences(differences)) +
          "\n\n<i>Restoring writes a new version and keeps the history. Deleted messages and removed members cannot be recovered.</i>",
        {
          parse_mode: "HTML",
          reply_markup: {
            inline_keyboard: [
              [{ text: `✅ Restore v${version}`, callback_data: `d:R:${chatId}:${version}` }],
              [{ text: "⬅️ Cancel", callback_data: `d:h:${chatId}` }],
            ],
          },
        },
      )
      .catch(() => undefined);
  });

  bot.callbackQuery(/^d:R:(-?\d+):(\d+)$/, async (ctx) => {
    const match = ctx.match as RegExpMatchArray;
    const chatId = Number(match[1]);
    const version = Number(match[2]);
    if (!(await guard(ctx, chatId))) return;

    let result;
    try {
      result = await performRollback(deps, {
        chatId,
        version,
        actorId: ctx.from!.id,
        updateId: ctx.update.update_id ?? null,
      });
    } catch (error) {
      await traceFailure(ctx, deps, chatId, version, "thrown", String(error));
      await ctx.answerCallbackQuery({ text: "Rollback failed. The failure was recorded.", show_alert: true }).catch(() => undefined);
      return;
    }

    if (!result.ok) {
      await traceFailure(ctx, deps, chatId, version, result.stage, `${result.state ?? ""} ${result.error ?? ""}`.trim());
      await ctx
        .answerCallbackQuery({
          text: `Not restored at ${result.stage}: ${result.error ?? result.state ?? "unknown"}`.slice(0, 190),
          show_alert: true,
        })
        .catch(() => undefined);
      return;
    }

    await deps.systemEvents({
      kind: "system",
      actorId: ctx.from!.id,
      chatId,
      action: "dna.rollback",
      outcome: "allowed",
      detail: `restored v${version} as v${result.newVersion} (${result.settings} settings)`,
    }).catch(() => undefined);

    await ctx.answerCallbackQuery({ text: "Restored.", show_alert: false }).catch(() => undefined);
    await ctx
      .editMessageText(
        `✅ Restored v${version}. Configuration is now <b>v${result.newVersion}</b> (${result.settings} settings).\n` +
          "<i>Settings only. Messages and members cannot be recovered.</i>",
        { parse_mode: "HTML" },
      )
      .catch(() => undefined);
  });
}
