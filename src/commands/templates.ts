// Guided templates, applied for real.
//
// A template is previewed as a difference against the current settings, applied only on
// confirmation, and every application writes a configuration snapshot through patchConfig.

import type { Composer, Context } from "grammy/web";
import type { BotDeps } from "../types";
import { escapeHtml, denyIfNotGroupStaff } from "../ui/guard";
import { isGroupType } from "../lib/telegram";
import { DNA_TO_COLUMN, dnaFromGroup, renderDifferences } from "../lib/dna";
import {
  TEMPLATES,
  previewChannelTemplate,
  previewGroupTemplate,
  templateByKey,
  templateName,
  templatePatch,
  templateSummary,
  templatesFor,
  type TemplateSpec,
} from "../lib/templates";
import { newActionRef } from "../lib/journal";

function isAdminStatus(status: unknown): boolean {
  const value = String(status ?? "");
  return value === "administrator" || value === "creator";
}

export function registerTemplateCommands(bot: Composer<Context>, deps: BotDeps): void {
  async function resolveTarget(ctx: Context, raw: string): Promise<number | null> {
    if (isGroupType(ctx.chat?.type)) return ctx.chat!.id;
    const first = raw.trim().split(/\s+/)[0] ?? "";
    return /^-?\d+$/.test(first) ? Number(first) : null;
  }

  async function denyIfNotTargetAdmin(ctx: Context, chatId: number): Promise<boolean> {
    try {
      const member = await ctx.api.getChatMember(chatId, ctx.from!.id);
      if (isAdminStatus((member as unknown as Record<string, unknown>).status)) return false;
    } catch {
      // Unreadable membership is a refusal.
    }
    await ctx.reply("⛔ You must be a Telegram administrator of that community.").catch(() => undefined);
    return true;
  }

  function listKeyboard(chatId: number, templates: TemplateSpec[]): { text: string; callback_data: string }[][] {
    const rows = templates.map((template) => [
      { text: templateName(template, "en"), callback_data: `t:p:${chatId}:${template.key}` },
    ]);
    return rows;
  }

  bot.command("templates", async (ctx) => {
    if (await denyIfNotGroupStaff(deps, ctx, "/templates")) return;
    const chatId = await resolveTarget(ctx, (ctx.match ?? "").toString());
    if (chatId === null) {
      await ctx.reply("Send /templates inside the community, or /templates <chat id> in private.");
      return;
    }
    if (await denyIfNotTargetAdmin(ctx, chatId)) return;

    const group = await deps.groups.getGroup(chatId);
    const channel = group ? null : await deps.channels.get(chatId);
    if (!group && !channel) {
      await ctx.reply("⛔ That community is not registered with this bot.");
      return;
    }
    const templates = templatesFor(group ? "group" : "channel");
    const name = group ? group.title : channel!.title;
    await ctx.reply(
      `🧩 <b>GUIDED TEMPLATES</b> — ${escapeHtml(name)}\n\n` +
        templates
          .map((template) => `• <b>${escapeHtml(templateName(template, "en"))}</b> — ${escapeHtml(templateSummary(template, "en"))}`)
          .join("\n") +
        "\n\n<i>Every template previews the difference first. Nothing is applied until you confirm.</i>",
      { parse_mode: "HTML", reply_markup: { inline_keyboard: listKeyboard(chatId, templates) } },
    );
  });

  bot.callbackQuery(/^t:p:(-?\d+):([a-z_]{3,24})$/, async (ctx) => {
    const match = ctx.match as RegExpMatchArray;
    const chatId = Number(match[1]);
    const key = String(match[2] ?? "");
    if (await denyIfNotTargetAdmin(ctx, chatId)) {
      await ctx.answerCallbackQuery({ text: "Administrators only.", show_alert: true }).catch(() => undefined);
      return;
    }
    const template = templateByKey(key);
    if (!template) {
      await ctx.answerCallbackQuery({ text: "Unknown template.", show_alert: true }).catch(() => undefined);
      return;
    }
    const group = await deps.groups.getGroup(chatId);
    const channel = group ? null : await deps.channels.get(chatId);
    if (!group && !channel) {
      await ctx.answerCallbackQuery({ text: "Community not registered.", show_alert: true }).catch(() => undefined);
      return;
    }
    if (template.target === "group" && !group) {
      await ctx.answerCallbackQuery({ text: "That template is for groups.", show_alert: true }).catch(() => undefined);
      return;
    }
    if (template.target === "channel" && !channel) {
      await ctx.answerCallbackQuery({ text: "That template is for channels.", show_alert: true }).catch(() => undefined);
      return;
    }

    let body: string;
    if (group) {
      const differences = previewGroupTemplate(template, dnaFromGroup(group as unknown as Record<string, unknown>));
      body =
        `🧩 <b>${escapeHtml(templateName(template, "en"))}</b>\n` +
        `<i>${escapeHtml(templateSummary(template, "en"))}</i>\n\n` +
        (differences.length === 0
          ? "Already matches this template."
          : `${renderDifferences(differences)}\n\n<i>${differences.length} settings would change. Enforcement stays off; anti-spam stays in dry run.</i>`);
    } else {
      const differences = previewChannelTemplate(template, {
        feature_enabled: channel!.featureEnabled,
        post_monitoring: channel!.postMonitoring,
        notifications_enabled: channel!.notificationsEnabled,
      });
      body =
        `🧩 <b>${escapeHtml(templateName(template, "en"))}</b>\n\n` +
        (differences.length === 0
          ? "Already matches this template."
          : differences.map((d) => `• ${escapeHtml(d.field)}: ${escapeHtml(String(d.from))} → ${escapeHtml(String(d.to))}`).join("\n"));
    }

    await ctx.answerCallbackQuery().catch(() => undefined);
    const keyboard = [
      [
        { text: "✅ Apply", callback_data: `t:a:${chatId}:${key}` },
        { text: "⬅️ Back", callback_data: `t:l:${chatId}` },
      ],
    ];
    await ctx.editMessageText(body, { parse_mode: "HTML", reply_markup: { inline_keyboard: keyboard } }).catch(() => undefined);
  });

  bot.callbackQuery(/^t:l:(-?\d+)$/, async (ctx) => {
    const chatId = Number((ctx.match as RegExpMatchArray)[1]);
    if (await denyIfNotTargetAdmin(ctx, chatId)) return;
    const group = await deps.groups.getGroup(chatId);
    const templates = templatesFor(group ? "group" : "channel");
    await ctx.answerCallbackQuery().catch(() => undefined);
    await ctx
      .editMessageText("🧩 <b>GUIDED TEMPLATES</b>\n\n<i>Pick a template to preview it.</i>", {
        parse_mode: "HTML",
        reply_markup: { inline_keyboard: listKeyboard(chatId, templates) },
      })
      .catch(() => undefined);
  });

  bot.callbackQuery(/^t:a:(-?\d+):([a-z_]{3,24})$/, async (ctx) => {
    const match = ctx.match as RegExpMatchArray;
    const chatId = Number(match[1]);
    const key = String(match[2] ?? "");
    if (await denyIfNotTargetAdmin(ctx, chatId)) {
      await ctx.answerCallbackQuery({ text: "Administrators only.", show_alert: true }).catch(() => undefined);
      return;
    }
    const template = templateByKey(key);
    if (!template) {
      await ctx.answerCallbackQuery({ text: "Unknown template.", show_alert: true }).catch(() => undefined);
      return;
    }

    const outcome = await deps.journal.run(
      {
        actionRef: newActionRef("t"),
        updateId: ctx.update.update_id ?? null,
        actorId: ctx.from!.id,
        chatId,
        engine: "community",
        actionType: "template.apply",
        args: { template: key },
        risk: "material",
        authStatus: "telegram_administrator",
        idempotencyKey: `template:${chatId}:${key}:${ctx.update.update_id ?? 0}`,
      },
      async () => {
        if (template.target === "group") {
          const patch = templatePatch(template, DNA_TO_COLUMN as unknown as Record<string, string>);
          const saved = await deps.groups.patchConfig(chatId, patch, ctx.from!.id);
          if (!saved) throw new Error("configuration write failed");
          return { settings: Object.keys(patch).length, version: saved.configVersion };
        }
        const saved = await deps.channels.patchConfig(chatId, template.channel ?? {}, ctx.from!.id);
        if (!saved) throw new Error("channel configuration write failed");
        return { settings: Object.keys(template.channel ?? {}).length, version: saved.configVersion };
      },
    );

    if (!outcome.ok) {
      await ctx.answerCallbackQuery({ text: `Not applied: ${outcome.state}`, show_alert: true }).catch(() => undefined);
      await ctx
        .editMessageText(
          `⚠️ <b>${escapeHtml(templateName(template, "en"))}</b> was not applied (${escapeHtml(outcome.state)}).\n` +
            `<code>${escapeHtml(outcome.error)}</code>`,
          { parse_mode: "HTML" },
        )
        .catch(() => undefined);
      return;
    }

    const value = outcome.value as { settings: number; version: number };
    await deps.templateStore.record({
      key,
      chatId,
      chatType: template.target,
      actorId: ctx.from!.id,
      version: value.version,
      settings: value.settings,
      at: new Date().toISOString(),
    });
    await deps.systemEvents({
      kind: "system",
      actorId: ctx.from!.id,
      chatId,
      action: "template.apply",
      outcome: "allowed",
      detail: `${key} v${value.version} (${value.settings} settings)`,
    }).catch(() => undefined);

    await ctx.answerCallbackQuery({ text: "Applied.", show_alert: false }).catch(() => undefined);
    await ctx
      .editMessageText(
        `✅ <b>${escapeHtml(templateName(template, "en"))}</b> applied.\n` +
          `${value.settings} settings written · configuration is now <b>v${value.version}</b>.\n` +
          "<i>Enforcement stays off and anti-spam stays in dry run until you enable it.</i>",
        { parse_mode: "HTML" },
      )
      .catch(() => undefined);
  });
}
