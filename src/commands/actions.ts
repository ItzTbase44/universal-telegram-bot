// Action journal interface.
//
// Owners can see what the bot tried to do, what it could not confirm, and record a decision
// about it. Nothing here re-executes an action: a recovery only changes the recorded state,
// because the bot cannot know whether the original request reached Telegram.

import type { Composer, Context } from "grammy/web";
import type { BotDeps } from "../types";
import { denyIfNotOwner, escapeHtml } from "../ui/guard";
import { isOwner } from "../middleware/owner";
import type { ActionState } from "../lib/journal";

const FILTERS: Record<string, ActionState[]> = {
  pending: ["PENDING", "AUTHORIZED", "EXECUTING"],
  uncertain: ["UNCERTAIN"],
  failed: ["FAILED"],
  completed: ["COMPLETED"],
  cancelled: ["CANCELLED"],
};

function age(iso: string): string {
  const then = Date.parse(iso);
  if (!Number.isFinite(then)) return "unknown";
  const minutes = Math.max(0, Math.round((Date.now() - then) / 60000));
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.round(minutes / 60);
  if (hours < 48) return `${hours}h`;
  return `${Math.round(hours / 24)}d`;
}

export function registerActionCommands(bot: Composer<Context>, deps: BotDeps): void {
  bot.command("actions", async (ctx) => {
    if (await denyIfNotOwner(deps, ctx, "/actions")) return;
    const filter = (ctx.match ?? "").toString().trim().toLowerCase() || "recent";
    const counts = await deps.journal.store.counts();
    const header = [
      "🗂 <b>ACTION JOURNAL</b>",
      "",
      `pending <b>${counts.PENDING + counts.AUTHORIZED + counts.EXECUTING}</b> · ` +
        `completed <b>${counts.COMPLETED}</b> · failed <b>${counts.FAILED}</b> · ` +
        `uncertain <b>${counts.UNCERTAIN}</b> · cancelled <b>${counts.CANCELLED}</b>`,
    ];

    let rows: Awaited<ReturnType<typeof deps.journal.store.recent>>;
    if (filter === "recent" || !FILTERS[filter]) {
      rows = await deps.journal.store.recent(8);
    } else {
      const wanted = FILTERS[filter];
      const pages = await Promise.all(wanted.map((state) => deps.journal.store.byState(state, 8)));
      rows = pages.flat().sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 8);
    }

    const lines = [...header, ""];
    if (rows.length === 0) {
      lines.push("<i>No actions recorded for this view.</i>");
    } else {
      for (const row of rows) {
        lines.push(
          `<code>${escapeHtml(row.actionRef)}</code> · ${escapeHtml(row.state)} · ` +
            `${escapeHtml(row.engine)}/${escapeHtml(row.actionType)} · ${age(row.createdAt)} ago`,
        );
      }
    }
    lines.push("");
    lines.push("<i>pending · uncertain · failed · completed · recent</i>");

    const keyboard = rows.slice(0, 6).map((row) => [
      { text: `🔎 ${row.actionRef}`, callback_data: `a:d:${row.actionRef}` },
    ]);
    keyboard.push([
      { text: "⏳ Pending", callback_data: "a:l:pending" },
      { text: "❓ Uncertain", callback_data: "a:l:uncertain" },
    ]);
    keyboard.push([
      { text: "⚠️ Failed", callback_data: "a:l:failed" },
      { text: "✅ Completed", callback_data: "a:l:completed" },
    ]);

    await ctx.reply(lines.join("\n"), {
      parse_mode: "HTML",
      reply_markup: { inline_keyboard: keyboard },
    });
  });

  bot.callbackQuery(/^a:l:(pending|uncertain|failed|completed|cancelled)$/, async (ctx) => {
    if (!isOwner(deps, ctx.from.id)) {
      await ctx.answerCallbackQuery({ text: "Owners only.", show_alert: true });
      return;
    }
    const state = String((ctx.match as RegExpMatchArray)[1] ?? "").toUpperCase() as ActionState;
    const rows = await deps.journal.store.byState(state, 8);
    await ctx.answerCallbackQuery();
    const body =
      rows.length === 0
        ? `<i>Nothing in ${state.toLowerCase()}.</i>`
        : rows
            .map(
              (row) =>
                `<code>${escapeHtml(row.actionRef)}</code> ${escapeHtml(row.engine)}/${escapeHtml(row.actionType)}` +
                ` · ${age(row.createdAt)} ago`,
            )
            .join("\n");
    const keyboard = rows.slice(0, 6).map((row) => [
      { text: `🔎 ${row.actionRef}`, callback_data: `a:d:${row.actionRef}` },
    ]);
    keyboard.push([{ text: "⬅️ Journal", callback_data: "a:l:recent" }]);
    await ctx
      .editMessageText(`🗂 <b>${escapeHtml(state)}</b>\n\n${body}`, {
        parse_mode: "HTML",
        reply_markup: { inline_keyboard: keyboard },
      })
      .catch(() => undefined);
  });

  bot.callbackQuery(/^a:d:([a-z0-9]{4,16})$/, async (ctx) => {
    if (!isOwner(deps, ctx.from.id)) {
      await ctx.answerCallbackQuery({ text: "Owners only.", show_alert: true });
      return;
    }
    const ref = String((ctx.match as RegExpMatchArray)[1] ?? "");
    const row = await deps.journal.store.byRef(ref);
    await ctx.answerCallbackQuery();
    if (!row) {
      await ctx.editMessageText("That action is not in the journal.").catch(() => undefined);
      return;
    }
    const lines = [
      `🗂 <b>${escapeHtml(row.actionRef)}</b>`,
      "",
      `State: <b>${escapeHtml(row.state)}</b>`,
      `Engine: ${escapeHtml(row.engine)} · type ${escapeHtml(row.actionType)}`,
      `Risk: ${escapeHtml(row.risk)} · auth ${escapeHtml(row.authStatus)}`,
      `Community: <code>${row.chatId ?? "none"}</code> · actor <code>${row.actorId ?? "none"}</code>`,
      `Update: <code>${row.updateId ?? "none"}</code>`,
      `Created: ${escapeHtml(row.createdAt)}`,
      row.executingAt ? `Executing: ${escapeHtml(row.executingAt)}` : "",
      row.completedAt ? `Completed: ${escapeHtml(row.completedAt)}` : "",
      row.error ? `Error: <code>${escapeHtml(row.error)}</code>` : "",
      row.resultJson ? `Result: <code>${escapeHtml(row.resultJson)}</code>` : "",
      row.recoveryStatus ? `Recovery: ${escapeHtml(row.recoveryStatus)}` : "",
      "",
      `Arguments: <code>${escapeHtml(row.argsJson)}</code>`,
    ].filter(Boolean);

    const keyboard: { text: string; callback_data: string }[][] = [];
    if (row.state === "UNCERTAIN") {
      lines.push("", "<i>An uncertain action may have reached Telegram. Check the community before deciding.</i>");
      keyboard.push([
        { text: "✅ It happened", callback_data: `a:r:${row.actionRef}:c` },
        { text: "❌ It did not", callback_data: `a:r:${row.actionRef}:f` },
      ]);
    }
    if (row.state === "PENDING" || row.state === "AUTHORIZED") {
      keyboard.push([{ text: "🚫 Cancel", callback_data: `a:r:${row.actionRef}:x` }]);
    }
    keyboard.push([{ text: "⬅️ Journal", callback_data: "a:l:recent" }]);
    await ctx
      .editMessageText(lines.join("\n"), {
        parse_mode: "HTML",
        reply_markup: { inline_keyboard: keyboard },
      })
      .catch(() => undefined);
  });

  // Recovery is a recorded decision, never a replay.
  bot.callbackQuery(/^a:r:([a-z0-9]{4,16}):(c|f|x)$/, async (ctx) => {
    if (!isOwner(deps, ctx.from.id)) {
      await ctx.answerCallbackQuery({ text: "Owners only.", show_alert: true });
      return;
    }
    const match = ctx.match as RegExpMatchArray;
    const ref = String(match[1] ?? "");
    const choice = String(match[2] ?? "");
    const decision = choice === "c" ? "confirmed_completed" : choice === "f" ? "confirmed_failed" : "cancelled";
    const result = await deps.journal.recover(ref, decision, ctx.from.id, "recorded from /actions");
    await ctx.answerCallbackQuery({
      text: result.ok ? `Recorded: ${result.state}` : result.error ?? "Could not record that",
      show_alert: true,
    });
    if (result.ok) {
      await deps.systemEvents({
        kind: "system",
        actorId: ctx.from.id,
        chatId: null,
        action: "journal.recovery",
        outcome: "allowed",
        detail: `${ref} -> ${result.state}`,
      }).catch(() => undefined);
      await ctx
        .editMessageText(
          `🗂 <b>${escapeHtml(ref)}</b> is now <b>${escapeHtml(String(result.state))}</b>.\n` +
            "<i>Recorded decision only. Nothing was re-sent to Telegram.</i>",
          { parse_mode: "HTML" },
        )
        .catch(() => undefined);
    }
  });
}
