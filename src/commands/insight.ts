// /insight — evidence-based reporting over stored rows.
import type { Composer, Context } from "grammy/web";
import { InputFile } from "grammy";
import type { BotDeps } from "../types";
import { denyIfNotOwner, escapeHtml } from "../ui/guard";
import { can, parsePlatformRole } from "../lib/rbac";
import {
  countRows, digest, groupByField, overview, overviewCsv, parseRangeKey, rangeFor, renderBreakdown, renderCount,
  type Count, type Range,
} from "../lib/insight";

function keyboard(range: Range): Array<Array<{ text: string; callback_data: string }>> {
  const mark = (key: string, label: string) => ({ text: `${range.key === key ? "• " : ""}${label}`, callback_data: `i:r:${key}` });
  return [
    [mark("today", "Today"), mark("7d", "7 days"), mark("30d", "30 days"), mark("all", "All")],
    [{ text: "📊 Overview", callback_data: "i:o" }],
    [{ text: "🛡 Security", callback_data: "i:s" }, { text: "⚖️ Moderation", callback_data: "i:m" }],
    [{ text: "📣 Delivery", callback_data: "i:d" }, { text: "👥 People", callback_data: "i:p" }],
    [{ text: "🧾 Journal", callback_data: "i:j" }, { text: "📤 Export CSV", callback_data: "i:x" }],
  ];
}

export function registerInsightCommands(bot: Composer<Context>, deps: BotDeps): void {
  async function allowed(userId: number): Promise<boolean> {
    if (deps.config.ownerIds.includes(userId)) return true;
    const profile = await deps.users.get(userId);
    return can(parsePlatformRole(profile?.role), "insight.view");
  }

  const sources = () => deps.analytics;

  async function overviewText(range: Range): Promise<{ text: string; rows: Array<{ label: string; count: Count }> }> {
    const src = sources();
    const report = await overview(src, range);
    const labels: Array<[string, Record<string, unknown>]> = [
      ["Registered groups", {}],
      ["Registered channels", {}],
    ];
    void labels;
    const rows: Array<{ label: string; count: Count }> = [];
    const pairs: Array<[string, keyof typeof src]> = [
      ["Registered groups", "groups"],
      ["Registered channels", "channels"],
      ["Shield transitions", "shield"],
      ["Spam events", "spam"],
      ["Moderation actions", "moderation"],
      ["Warnings", "warnings"],
      ["Forward events", "forward"],
      ["Studio posts", "studio"],
      ["Join requests", "joinRequests"],
      ["Support tickets", "support"],
      ["Journal entries", "journal"],
      ["Vault files", "vault"],
      ["Config versions", "configHistory"],
    ];
    for (const [label, key] of pairs) {
      rows.push({ label, count: await countRows(src[key] ?? null, range) });
    }
    return { text: report.lines.join("\n"), rows };
  }

  bot.command("insight", async (ctx) => {
    const userId = ctx.from?.id;
    if (!userId) return;
    if (await denyIfNotOwner(deps, ctx, "/insight")) return;
    // Read-only engine: the stored observation is the only durable trace that the handler ran.
    void deps.systemEvents({
      kind: "module",
      actorId: userId,
      chatId: ctx.chat?.id ?? null,
      action: "insight.open",
      outcome: "info",
      detail: "insight.open:today",
    });
    const range = rangeFor("today");
    await ctx.reply(
      [
        "📈 <b>NEXUS INSIGHT</b>",
        "",
        `Range: <b>${range.label}</b>`,
        "",
        "<i>Every figure is counted from stored rows. Capped listings say so; unreadable sources say unavailable.</i>",
      ].join("\n"),
      { parse_mode: "HTML", reply_markup: { inline_keyboard: keyboard(range) } },
    ).catch(() => undefined);
  });

  bot.callbackQuery(/^i:r:(today|7d|30d|all)$/, async (ctx) => {
    if (!(await allowed(ctx.from.id))) return ctx.answerCallbackQuery({ text: "Not authorized", show_alert: true }).catch(() => undefined);
    const range = rangeFor(parseRangeKey(ctx.match[1]));
    await ctx.answerCallbackQuery({ text: range.label }).catch(() => undefined);
    const report = await overview(sources(), range);
    await ctx.editMessageText(
      [`📈 <b>NEXUS INSIGHT</b>`, `Range: <b>${range.label}</b>`, "", ...report.lines].join("\n"),
      { parse_mode: "HTML", reply_markup: { inline_keyboard: keyboard(range) } },
    ).catch(() => undefined);
  });

  bot.callbackQuery("i:o", async (ctx) => {
    if (!(await allowed(ctx.from.id))) return ctx.answerCallbackQuery({ text: "Not authorized", show_alert: true }).catch(() => undefined);
    const range = rangeFor("today");
    await ctx.answerCallbackQuery().catch(() => undefined);
    const report = await overview(sources(), range);
    await ctx.editMessageText(
      [`📊 <b>OVERVIEW</b> — ${range.label}`, "", ...report.lines].join("\n"),
      { parse_mode: "HTML", reply_markup: { inline_keyboard: keyboard(range) } },
    ).catch(() => undefined);
  });

  const section = (data: string, title: string, build: (range: Range) => Promise<string[]>) => {
    bot.callbackQuery(data, async (ctx) => {
      if (!(await allowed(ctx.from.id))) return ctx.answerCallbackQuery({ text: "Not authorized", show_alert: true }).catch(() => undefined);
      const range = rangeFor("today");
      await ctx.answerCallbackQuery().catch(() => undefined);
      const lines = await build(range);
      await ctx.editMessageText([`${title} — ${range.label}`, "", ...lines].join("\n"), {
        parse_mode: "HTML",
        reply_markup: { inline_keyboard: keyboard(range) },
      }).catch(() => undefined);
    });
  };

  section("i:s", "🛡 <b>SECURITY</b>", async (range) => {
    const src = sources();
    const shield = await countRows(src.shield, range);
    const spam = await countRows(src.spam, range);
    const moderation = await countRows(src.moderation, range);
    const warnings = await countRows(src.warnings, range);
    let transitions = "no shield transitions stored";
    try {
      const page = src.shield ? await src.shield.filter({}, { limit: 100, sort: "-updated_at" }) : { items: [] };
      const buckets = groupByField(page.items ?? [], "level");
      transitions = renderBreakdown("Shield levels reached", buckets);
    } catch {
      transitions = "Shield levels reached: <i>unavailable</i>";
    }
    return [
      renderCount("Shield transitions", shield),
      renderCount("Spam events", spam),
      renderCount("Moderation actions", moderation),
      renderCount("Warnings", warnings),
      "",
      transitions,
    ];
  });

  section("i:m", "⚖️ <b>MODERATION</b>", async (range) => {
    const src = sources();
    const moderation = await countRows(src.moderation, range);
    let actions = "no moderation actions stored";
    try {
      const page = src.moderation ? await src.moderation.filter({}, { limit: 100, sort: "-at" }) : { items: [] };
      actions = renderBreakdown("Actions", groupByField(page.items ?? [], "action"));
    } catch {
      actions = "Actions: <i>unavailable</i>";
    }
    return [renderCount("Moderation actions", moderation), "", actions];
  });

  section("i:d", "📣 <b>DELIVERY</b>", async (range) => {
    const src = sources();
    const forward = await countRows(src.forward, range);
    const studio = await countRows(src.studio, range);
    let states = "no delivery rows stored";
    try {
      const page = src.forward ? await src.forward.filter({}, { limit: 100, sort: "-at" }) : { items: [] };
      states = renderBreakdown("Forward outcomes", groupByField(page.items ?? [], "status"));
    } catch {
      states = "Forward outcomes: <i>unavailable</i>";
    }
    return [renderCount("Forward events", forward), renderCount("Studio posts", studio), "", states];
  });

  section("i:p", "👥 <b>PEOPLE</b>", async (range) => {
    const src = sources();
    const joins = await countRows(src.joinRequests, range);
    const support = await countRows(src.support, range);
    const vault = await countRows(src.vault, range);
    return [renderCount("Join requests", joins), renderCount("Support tickets", support), renderCount("Vault files", vault)];
  });

  section("i:j", "🧾 <b>JOURNAL</b>", async (range) => {
    const src = sources();
    const journal = await countRows(src.journal, range);
    let states = "no journal rows stored";
    try {
      const page = src.journal ? await src.journal.filter({}, { limit: 100, sort: "-created_at" }) : { items: [] };
      states = renderBreakdown("Outcomes", groupByField(page.items ?? [], "state"));
    } catch {
      states = "Outcomes: <i>unavailable</i>";
    }
    return [renderCount("Journal entries", journal), "", states];
  });

  bot.callbackQuery("i:x", async (ctx) => {
    if (!(await allowed(ctx.from.id))) return ctx.answerCallbackQuery({ text: "Not authorized", show_alert: true }).catch(() => undefined);
    const range = rangeFor("today");
    const report = await overviewText(range);
    const csv = overviewCsv(range, report.rows);
    await ctx.answerCallbackQuery({ text: "Exporting…" }).catch(() => undefined);
    try {
      await ctx.api.sendDocument(
        ctx.chat?.id ?? ctx.from.id,
        new InputFile(new TextEncoder().encode(csv), `nexus-insight-${range.key}.csv`),
        { caption: `NEXUS INSIGHT export · ${range.label} · ${range.since ? `since ${range.since.slice(0, 16)}` : "all stored history"}` },
      );
    } catch {
      await ctx.reply(`📤 Export failed. CSV content:\n<pre>${escapeHtml(csv.slice(0, 3000))}</pre>`, { parse_mode: "HTML" }).catch(() => undefined);
    }
  });

  // Exposed for FLOW's digest action without importing the command module there.
  void digest;
}
