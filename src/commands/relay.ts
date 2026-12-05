// NEXUS RELAY control center.
//
// A rule is created paused, only between communities the operator actually administers, and
// only after the bot is confirmed able to post at the destination. Activation is a separate,
// explicit press. Delivery itself lives in modules/forwarding and is journalled there.

import type { Composer, Context } from "grammy/web";
import type { BotDeps } from "../types";
import { denyIfNotGroupStaff, denyIfNotOwner, escapeHtml } from "../ui/guard";
import { isGroupType } from "../lib/telegram";
import { isOwner } from "../middleware/owner";
import { newActionRef } from "../lib/journal";
import type { ForwardRoute } from "../lib/forward-routes";

const MODES: Array<{ key: "copy" | "forward"; label: string; note: string }> = [
  { key: "copy", label: "Copy", note: "caption wrappers apply, no forward header" },
  { key: "forward", label: "Forward", note: "native header, caption cannot be rewritten" },
];

const CAPTIONS: Array<{ key: string; label: string }> = [
  { key: "keep", label: "Keep caption" },
  { key: "strip", label: "Strip caption" },
  { key: "prefix", label: "Prefix caption" },
];

function isAdminStatus(status: unknown): boolean {
  const value = String(status ?? "").toLowerCase();
  return value === "administrator" || value === "creator";
}

/** Live check: the operator must administer both ends of the route. */
async function operatorAdminsBoth(
  ctx: Context,
  sourceId: number,
  destId: number,
): Promise<{ ok: boolean; reason: string }> {
  const userId = ctx.from?.id;
  if (!userId) return { ok: false, reason: "no actor" };
  try {
    const [source, dest] = await Promise.all([
      ctx.api.getChatMember(sourceId, userId),
      ctx.api.getChatMember(destId, userId),
    ]);
    if (!isAdminStatus(source.status)) return { ok: false, reason: "not an administrator of the source" };
    if (!isAdminStatus(dest.status)) return { ok: false, reason: "not an administrator of the destination" };
    return { ok: true, reason: "" };
  } catch {
    return { ok: false, reason: "membership could not be verified" };
  }
}

/** Live check: the bot itself must be able to post at the destination. */
async function botCanPost(
  ctx: Context,
  destId: number,
  chatType: string,
): Promise<{ ok: boolean; reason: string }> {
  const botId = ctx.me?.id;
  if (!botId) return { ok: false, reason: "bot identity unavailable" };
  try {
    const member = (await ctx.api.getChatMember(destId, botId)) as unknown as Record<string, unknown>;
    if (chatType === "channel") {
      return member.can_post_messages === true
        ? { ok: true, reason: "" }
        : { ok: false, reason: "bot lacks can_post_messages in the destination channel" };
    }
    return member.can_send_messages === false
      ? { ok: false, reason: "bot cannot send messages in the destination" }
      : { ok: true, reason: "" };
  } catch {
    return { ok: false, reason: "bot membership could not be verified" };
  }
}

function ruleLine(route: ForwardRoute): string {
  const state = route.enabled ? "▶️" : "⏸";
  return `${state} <code>${escapeHtml(route.routeId)}</code> ${escapeHtml(route.name)} · ${route.deliveryMode} · ${route.sourceChatId} → ${route.destChatId}`;
}

function ruleCard(route: ForwardRoute): string {
  return [
    `🔄 <b>${escapeHtml(route.name)}</b> <code>${escapeHtml(route.routeId)}</code>`,
    "",
    `Source <code>${route.sourceChatId}</code> · destination <code>${route.destChatId}</code>`,
    `Mode <b>${route.deliveryMode}</b> · caption <b>${route.captionMode}</b>`,
    `Include <code>${escapeHtml(route.keywordsInclude.join(",") || "—")}</code> · exclude <code>${escapeHtml(route.keywordsExclude.join(",") || "—")}</code>`,
    `Media <code>${escapeHtml(route.mediaTypes.join(",") || "all")}</code>`,
    `Links <b>${route.blockLinks ? "blocked" : "allowed"}</b> · forwarded <b>${route.blockForwarded ? "blocked" : "allowed"}</b>`,
    `Delivery limit <b>${route.deliveryLimit > 0 ? route.deliveryLimit : "none"}</b>`,
    `Status <b>${route.enabled ? "active" : "paused"}</b> · revision ${route.configVersion}`,
    "",
    "<i>Rules start paused. Activation is a separate, explicit step.</i>",
  ].join("\n");
}

export function registerRelayCommands(bot: Composer<Context>, deps: BotDeps): void {
  const operatorGate = async (ctx: Context): Promise<boolean> => {
    if (isGroupType(ctx.chat?.type)) return denyIfNotGroupStaff(deps, ctx, "/relay");
    if (isOwner(deps, ctx.from?.id)) return true;
    await ctx
      .reply("⛔ The relay control center is for owners in private chat, or administrators in a group.")
      .catch(() => undefined);
    return false;
  };

  const communities = async (): Promise<{ groups: number[]; channels: number[] }> => {
    const [groups, channels] = await Promise.all([deps.groups.listGroups(100), deps.channels.list(100)]);
    return {
      groups: groups.filter((g) => g.status === "active").map((g) => g.chatId),
      channels: channels.filter((c) => c.status === "active").map((c) => c.chatId),
    };
  };

  const destTypeOf = async (dest: number): Promise<string> => {
    const channels = await deps.channels.list(100);
    return channels.find((c) => c.chatId === dest) ? "channel" : "group";
  };

  const panel = async (ctx: Context): Promise<void> => {
    const routes = await deps.forwardRoutes.all(100);
    const active = routes.filter((r) => r.enabled).length;
    const lines = [
      "🔄 <b>NEXUS RELAY</b>",
      "",
      `<b>${routes.length}</b> rules · <b>${active}</b> active · <b>${routes.length - active}</b> paused`,
      "",
      ...(routes.length === 0
        ? ["<i>No rules yet. Create one — it starts paused.</i>"]
        : routes.slice(0, 10).map(ruleLine)),
    ];
    const rows = routes.slice(0, 10).map((route) => [
      {
        text: `${route.enabled ? "⏸ Pause" : "▶️ Activate"} ${route.routeId}`,
        callback_data: `${route.enabled ? "rl:off" : "rl:on"}:${route.routeId}`,
      },
      { text: `🧪 Test ${route.routeId}`, callback_data: `rl:t:${route.routeId}` },
      { text: `⚙️ ${route.routeId}`, callback_data: `rl:r:${route.routeId}` },
    ]);
    await ctx
      .reply(lines.join("\n"), {
        parse_mode: "HTML",
        reply_markup: {
          inline_keyboard: [
            ...rows,
            [{ text: "➕ Create forward rule", callback_data: "rl:c" }],
            [
              { text: "📊 History", callback_data: "rl:h:all" },
              { text: "❌ Failed", callback_data: "rl:f" },
              { text: "⚠️ Uncertain", callback_data: "rl:u" },
            ],
            [{ text: "⚙️ Settings", callback_data: "rl:set" }],
          ],
        },
      })
      .catch(() => undefined);
  };

  bot.command("relay", async (ctx) => {
    // Private chat is owner-only; a group needs live administrator rights.
    if (isGroupType(ctx.chat?.type)) {
      if (await denyIfNotGroupStaff(deps, ctx, "/relay")) return;
    } else if (await denyIfNotOwner(deps, ctx, "/relay")) {
      return;
    }
    const args = String((ctx.match as string | undefined) ?? "").trim();
    if (args.length === 0) {
      await panel(ctx);
      return;
    }
    // /relay kw <id> include|exclude <comma,list>
    const parts = args.split(/\s+/);
    if (parts[0]?.toLowerCase() !== "kw" || parts.length < 4) {
      await ctx.reply("Use /relay for the panel, or /relay kw <id> include|exclude <comma,list>.");
      return;
    }
    const routeId = String(parts[1]);
    const which = String(parts[2]).toLowerCase();
    if (which !== "include" && which !== "exclude") {
      await ctx.reply("Keyword list must be include or exclude.");
      return;
    }
    const route = await deps.forwardRoutes.byRouteId(routeId);
    if (!route) {
      await ctx.reply("Unknown rule.");
      return;
    }
    const list = parts.slice(3).join(" ").split(",").map((v) => v.trim()).filter((v) => v.length > 0);
    const patch = which === "include" ? { keywords_include: list.join(",") } : { keywords_exclude: list.join(",") };
    const outcome = await deps.journal.run(
      {
        actionRef: newActionRef("k"),
        updateId: Number(ctx.update.update_id ?? 0),
        actorId: ctx.from?.id ?? 0,
        chatId: route.destChatId,
        engine: "relay",
        actionType: "relay.rule.keywords",
        args: { route: routeId, field: which, count: list.length },
        risk: "low",
        authStatus: "telegram_administrator",
        idempotencyKey: `relay:kw:${routeId}:${which}:${route.configVersion}`,
      },
      async () => {
        const updated = await deps.forwardRoutes.patch(routeId, patch, ctx.from?.id ?? 0);
        if (!updated) throw new Error("rule could not be updated");
        return true;
      },
    );
    await ctx.reply(
      outcome.ok
        ? `✅ ${which} list saved (${list.length} term(s)).`
        : `⛔ Not saved: ${outcome.state}.`,
    );
  });

  bot.callbackQuery("rl:p", async (ctx) => {
    if (!(await operatorGate(ctx))) return;
    await ctx.answerCallbackQuery().catch(() => undefined);
    await panel(ctx);
  });

  bot.callbackQuery("rl:set", async (ctx) => {
    if (!(await operatorGate(ctx))) return;
    await ctx.answerCallbackQuery().catch(() => undefined);
    const text = [
      "⚙️ <b>RELAY delivery protections</b>",
      "",
      "• Duplicate prevention: one delivery per route and source message",
      "• Retry: a definite rejection may be retried once; a timeout is recorded UNCERTAIN and never resent",
      "• Loop prevention: a destination that is also a source of the same route is skipped",
      "• Album handling: <b>unavailable</b> — no durable buffering exists on this platform",
      "• Delayed or scheduled forwarding: <b>unavailable</b> — no durable scheduler",
      "",
      "<i>Forward mode cannot rewrite captions. Copy mode applies prefix and suffix.</i>",
    ].join("\n");
    await ctx.reply(text, { parse_mode: "HTML" }).catch(() => undefined);
  });

  bot.callbackQuery("rl:c", async (ctx) => {
    if (!(await operatorGate(ctx))) return;
    await ctx.answerCallbackQuery().catch(() => undefined);
    const { groups, channels } = await communities();
    if (groups.length + channels.length === 0) {
      await ctx.reply("No active communities are registered, so there is nothing to route between.").catch(() => undefined);
      return;
    }
    await ctx
      .reply("1/4 <b>Choose the source community</b>", {
        parse_mode: "HTML",
        reply_markup: {
          inline_keyboard: [
            ...groups.slice(0, 8).map((id) => [{ text: `👥 ${id}`, callback_data: `rl:s:${id}` }]),
            ...channels.slice(0, 6).map((id) => [{ text: `📢 ${id}`, callback_data: `rl:s:${id}` }]),
            [{ text: "🔙 Back", callback_data: "rl:p" }],
          ],
        },
      })
      .catch(() => undefined);
  });

  bot.callbackQuery(/^rl:s:(-?\d+)$/, async (ctx) => {
    if (!(await operatorGate(ctx))) return;
    await ctx.answerCallbackQuery().catch(() => undefined);
    const source = Number((ctx.match as RegExpMatchArray)[1]);
    const { groups, channels } = await communities();
    const options = [...groups, ...channels].filter((id) => id !== source);
    if (options.length === 0) {
      await ctx.reply("A second active community is needed as the destination.").catch(() => undefined);
      return;
    }
    await ctx
      .reply(`2/4 <b>Choose the destination</b> for source <code>${source}</code>`, {
        parse_mode: "HTML",
        reply_markup: {
          inline_keyboard: [
            ...groups.filter((id) => id !== source).slice(0, 8).map((id) => [{ text: `👥 ${id}`, callback_data: `rl:d:${source}:${id}` }]),
            ...channels.slice(0, 6).map((id) => [{ text: `📢 ${id}`, callback_data: `rl:d:${source}:${id}` }]),
            [{ text: "🔙 Back", callback_data: "rl:c" }],
          ],
        },
      })
      .catch(() => undefined);
  });

  bot.callbackQuery(/^rl:d:(-?\d+):(-?\d+)$/, async (ctx) => {
    if (!(await operatorGate(ctx))) return;
    await ctx.answerCallbackQuery().catch(() => undefined);
    const match = ctx.match as RegExpMatchArray;
    const source = Number(match[1]);
    const dest = Number(match[2]);
    await ctx
      .reply(
        `3/4 <b>Choose the forwarding mode</b>\n<code>${source}</code> → <code>${dest}</code>\n\n${MODES.map((m) => `• <b>${m.label}</b>: ${m.note}`).join("\n")}`,
        {
          parse_mode: "HTML",
          reply_markup: {
            inline_keyboard: [
              ...MODES.map((m) => [{ text: m.label, callback_data: `rl:m:${source}:${dest}:${m.key}` }]),
              [{ text: "🔙 Back", callback_data: `rl:s:${source}` }],
            ],
          },
        },
      )
      .catch(() => undefined);
  });

  bot.callbackQuery(/^rl:m:(-?\d+):(-?\d+):(copy|forward)$/, async (ctx) => {
    if (!(await operatorGate(ctx))) return;
    await ctx.answerCallbackQuery().catch(() => undefined);
    const match = ctx.match as RegExpMatchArray;
    const source = Number(match[1]);
    const dest = Number(match[2]);
    const mode = match[3];
    await ctx
      .reply("4/4 <b>Choose the caption policy</b>", {
        parse_mode: "HTML",
        reply_markup: {
          inline_keyboard: [
            ...CAPTIONS.map((c) => [{ text: c.label, callback_data: `rl:x:${source}:${dest}:${mode}:${c.key}` }]),
            [{ text: "🔙 Back", callback_data: `rl:d:${source}:${dest}` }],
          ],
        },
      })
      .catch(() => undefined);
  });

  bot.callbackQuery(/^rl:x:(-?\d+):(-?\d+):(copy|forward):(keep|strip|prefix)$/, async (ctx) => {
    if (!(await operatorGate(ctx))) return;
    const match = ctx.match as RegExpMatchArray;
    const source = Number(match[1]);
    const dest = Number(match[2]);
    const mode = match[3] as "copy" | "forward";
    const caption = match[4];

    const rights = await operatorAdminsBoth(ctx, source, dest);
    if (!rights.ok) {
      await ctx.answerCallbackQuery({ text: `Refused: ${rights.reason}.`, show_alert: true }).catch(() => undefined);
      return;
    }
    const destType = await destTypeOf(dest);
    const posting = await botCanPost(ctx, dest, destType);
    if (!posting.ok) {
      await ctx.answerCallbackQuery({ text: `Refused: ${posting.reason}.`, show_alert: true }).catch(() => undefined);
      return;
    }

    const outcome = await deps.journal.run(
      {
        actionRef: newActionRef("rl"),
        updateId: ctx.update.update_id ?? null,
        actorId: ctx.from?.id ?? null,
        chatId: dest,
        engine: "relay",
        actionType: "relay.rule.create",
        args: { source, dest, mode, caption },
        risk: "material",
        authStatus: "telegram_administrator",
        idempotencyKey: `relay:create:${source}:${dest}:${mode}:${caption}`,
      },
      async () => {
        const created = await deps.forwardRoutes.create({
          sourceChatId: source,
          sourceChatType: "supergroup",
          destChatId: dest,
          destChatType: destType,
          name: `relay ${source}→${dest}`,
          by: ctx.from?.id ?? 0,
        });
        if (!created) throw new Error("route could not be stored");
        await deps.forwardRoutes.patch(
          created.routeId,
          {
            delivery_mode: mode,
            caption_mode: caption === "prefix" ? "custom" : caption,
            enabled: false,
            updated_at: new Date().toISOString(),
          },
          ctx.from?.id ?? 0,
        );
        return created.routeId;
      },
    );

    await ctx.answerCallbackQuery().catch(() => undefined);
    if (!outcome.ok) {
      await ctx
        .reply(`⛔ Rule not created (${escapeHtml(outcome.state)}): ${escapeHtml(String(outcome.error ?? "").slice(0, 120))}`)
        .catch(() => undefined);
      return;
    }
    const route = await deps.forwardRoutes.byRouteId(String(outcome.value));
    await ctx
      .reply(`✅ Rule created <b>paused</b>.\n\n${route ? ruleCard(route) : ""}`, { parse_mode: "HTML" })
      .catch(() => undefined);
  });

  bot.callbackQuery(/^rl:(on|off):([a-z0-9]+)$/, async (ctx) => {
    if (!(await operatorGate(ctx))) return;
    const match = ctx.match as RegExpMatchArray;
    const enable = match[1] === "on";
    const routeId = String(match[2] ?? "");
    const route = await deps.forwardRoutes.byRouteId(routeId);
    if (!route) {
      await ctx.answerCallbackQuery({ text: "Unknown rule.", show_alert: true }).catch(() => undefined);
      return;
    }
    const rights = await operatorAdminsBoth(ctx, route.sourceChatId, route.destChatId);
    if (!rights.ok) {
      await ctx.answerCallbackQuery({ text: `Refused: ${rights.reason}.`, show_alert: true }).catch(() => undefined);
      return;
    }
    const posting = await botCanPost(ctx, route.destChatId, await destTypeOf(route.destChatId));
    if (!posting.ok) {
      await ctx.answerCallbackQuery({ text: `Refused: ${posting.reason}.`, show_alert: true }).catch(() => undefined);
      return;
    }
    const outcome = await deps.journal.run(
      {
        actionRef: newActionRef("rl"),
        updateId: ctx.update.update_id ?? null,
        actorId: ctx.from?.id ?? null,
        chatId: route.destChatId,
        engine: "relay",
        actionType: enable ? "relay.rule.activate" : "relay.rule.pause",
        args: { route: routeId },
        risk: "material",
        authStatus: "telegram_administrator",
        idempotencyKey: `relay:${enable ? "on" : "off"}:${routeId}:${route.configVersion}`,
      },
      async () => {
        const updated = await deps.forwardRoutes.patch(routeId, { enabled: enable }, ctx.from?.id ?? 0);
        if (!updated) throw new Error("rule could not be updated");
        return true;
      },
    );
    await ctx
      .answerCallbackQuery({ text: outcome.ok ? (enable ? "Activated" : "Paused") : `Failed: ${outcome.state}` })
      .catch(() => undefined);
    if (outcome.ok) await panel(ctx);
  });

  bot.callbackQuery(/^rl:r:([a-z0-9]+)$/, async (ctx) => {
    if (!(await operatorGate(ctx))) return;
    const routeId = String((ctx.match as RegExpMatchArray)[1] ?? "");
    const route = await deps.forwardRoutes.byRouteId(routeId);
    if (!route) {
      await ctx.answerCallbackQuery({ text: "Unknown rule.", show_alert: true }).catch(() => undefined);
      return;
    }
    await ctx.answerCallbackQuery().catch(() => undefined);
    await ctx.reply(ruleCard(route), {
      parse_mode: "HTML",
      reply_markup: {
        inline_keyboard: [
          [
            { text: route.blockLinks ? "🔗 Unblock links" : "🔗 Block links", callback_data: `rl:fl:${route.routeId}` },
            { text: route.blockForwarded ? "➡️ Allow fwd" : "➡️ Block fwd", callback_data: `rl:fw:${route.routeId}` },
          ],
          [
            { text: `📦 Limit ${route.deliveryLimit > 0 ? route.deliveryLimit : "none"}`, callback_data: `rl:dl:${route.routeId}` },
            { text: route.enabled ? "⏸ Pause" : "▶️ Activate", callback_data: `${route.enabled ? "rl:off" : "rl:on"}:${route.routeId}` },
          ],
          [
            { text: "📊 History", callback_data: `rl:h:${route.routeId}` },
            { text: "🔙 Rules", callback_data: "rl:p" },
          ],
        ],
      },
    });
  });

  bot.callbackQuery(/^rl:(fl|fw|dl):([a-z0-9]+)$/, async (ctx) => {
    if (!(await operatorGate(ctx))) return;
    const which = String((ctx.match as RegExpMatchArray)[1] ?? "");
    const routeId = String((ctx.match as RegExpMatchArray)[2] ?? "");
    const route = await deps.forwardRoutes.byRouteId(routeId);
    if (!route) {
      await ctx.answerCallbackQuery({ text: "Unknown rule.", show_alert: true }).catch(() => undefined);
      return;
    }
    const patch: Record<string, unknown> =
      which === "fl"
        ? { block_links: !route.blockLinks }
        : which === "fw"
          ? { block_forwarded: !route.blockForwarded }
          : { delivery_limit: route.deliveryLimit >= 50 ? 0 : route.deliveryLimit === 0 ? 5 : route.deliveryLimit * 2 };
    const outcome = await deps.journal.run(
      {
        actionRef: newActionRef("r"),
        updateId: Number(ctx.update.update_id ?? 0),
        actorId: ctx.from?.id ?? 0,
        chatId: route.destChatId,
        engine: "relay",
        actionType: "relay.rule.filters",
        args: { route: routeId, field: which, patch },
        risk: "low",
        authStatus: "telegram_administrator",
        idempotencyKey: `relay:filters:${routeId}:${which}:${route.configVersion}`,
      },
      async () => {
        const updated = await deps.forwardRoutes.patch(routeId, patch, ctx.from?.id ?? 0);
        if (!updated) throw new Error("rule could not be updated");
        return true;
      },
    );
    await ctx.answerCallbackQuery({ text: outcome.ok ? "Saved" : `Failed: ${outcome.state}` }).catch(() => undefined);
    if (outcome.ok) await panel(ctx);
  });

  bot.callbackQuery(/^rl:D:([a-z0-9]+)$/, async (ctx) => {
    if (!(await operatorGate(ctx))) return;
    const routeId = String((ctx.match as RegExpMatchArray)[1] ?? "");
    await ctx.answerCallbackQuery().catch(() => undefined);
    await ctx
      .reply(`Delete rule <code>${escapeHtml(routeId)}</code>? Delivery history is kept.`, {
        parse_mode: "HTML",
        reply_markup: {
          inline_keyboard: [
            [
              { text: "🗑 Delete", callback_data: `rl:del:${routeId}` },
              { text: "🔙 Keep", callback_data: "rl:p" },
            ],
          ],
        },
      })
      .catch(() => undefined);
  });

  bot.callbackQuery(/^rl:del:([a-z0-9]+)$/, async (ctx) => {
    if (!(await operatorGate(ctx))) return;
    const routeId = String((ctx.match as RegExpMatchArray)[1] ?? "");
    const route = await deps.forwardRoutes.byRouteId(routeId);
    if (!route) {
      await ctx.answerCallbackQuery({ text: "Unknown rule.", show_alert: true }).catch(() => undefined);
      return;
    }
    const outcome = await deps.journal.run(
      {
        actionRef: newActionRef("rl"),
        updateId: ctx.update.update_id ?? null,
        actorId: ctx.from?.id ?? null,
        chatId: route.destChatId,
        engine: "relay",
        actionType: "relay.rule.delete",
        args: { route: routeId },
        risk: "material",
        authStatus: "telegram_administrator",
        idempotencyKey: `relay:del:${routeId}`,
      },
      async () => {
        const removed = await deps.forwardRoutes.remove(routeId);
        if (!removed) throw new Error("rule could not be removed");
        return true;
      },
    );
    await ctx.answerCallbackQuery({ text: outcome.ok ? "Deleted" : `Failed: ${outcome.state}` }).catch(() => undefined);
    if (outcome.ok) await panel(ctx);
  });

  bot.callbackQuery(/^rl:t:([a-z0-9]+)$/, async (ctx) => {
    if (!(await operatorGate(ctx))) return;
    const routeId = String((ctx.match as RegExpMatchArray)[1] ?? "");
    const route = await deps.forwardRoutes.byRouteId(routeId);
    if (!route) {
      await ctx.answerCallbackQuery({ text: "Unknown rule.", show_alert: true }).catch(() => undefined);
      return;
    }
    const rights = await operatorAdminsBoth(ctx, route.sourceChatId, route.destChatId);
    if (!rights.ok) {
      await ctx.answerCallbackQuery({ text: `Refused: ${rights.reason}.`, show_alert: true }).catch(() => undefined);
      return;
    }
    const text = `🧪 NEXUS RELAY test · rule ${routeId} · synthetic message, not community content`;
    const outcome = await deps.journal.run(
      {
        actionRef: newActionRef("rl"),
        updateId: ctx.update.update_id ?? null,
        actorId: ctx.from?.id ?? null,
        chatId: route.destChatId,
        engine: "relay",
        actionType: "relay.test",
        args: { route: routeId },
        risk: "material",
        authStatus: "telegram_administrator",
        idempotencyKey: `relay:test:${routeId}:${Date.now()}`,
      },
      () => ctx.api.sendMessage(route.destChatId, text),
    );
    await ctx.answerCallbackQuery().catch(() => undefined);
    if (!outcome.ok) {
      await ctx
        .reply(`⚠️ Test delivery ${outcome.state}: ${escapeHtml(String(outcome.error ?? "").slice(0, 120))}`)
        .catch(() => undefined);
      return;
    }
    const messageId = Number((outcome.value as { message_id?: number })?.message_id ?? 0);
    await ctx
      .reply(
        `✅ Test delivered to <code>${route.destChatId}</code>, message id <code>${messageId}</code>.\n` +
          `<i>Journal ${escapeHtml(outcome.actionRef)} · rule still ${route.enabled ? "active" : "paused"}.</i>`,
        { parse_mode: "HTML" },
      )
      .catch(() => undefined);
  });

  bot.callbackQuery(/^rl:h:(all|[a-z0-9]+)$/, async (ctx) => {
    if (!(await operatorGate(ctx))) return;
    await ctx.answerCallbackQuery().catch(() => undefined);
    const which = String((ctx.match as RegExpMatchArray)[1] ?? "all");
    const routes = await deps.forwardRoutes.all(100);
    const targets = which === "all" ? routes.slice(0, 5) : routes.filter((r) => r.routeId === which);
    if (targets.length === 0) {
      await ctx.reply("No delivery history for that rule.").catch(() => undefined);
      return;
    }
    const lines = ["📊 <b>Delivery history</b>", ""];
    for (const route of targets) {
      const events = await deps.forwardEvents.recent(route.routeId, 5);
      lines.push(`<b>${escapeHtml(route.routeId)}</b> ${escapeHtml(route.name)}`);
      if (events.length === 0) lines.push("· <i>no deliveries recorded</i>");
      for (const event of events) {
        lines.push(
          `· <code>${escapeHtml(String(event.status ?? "?"))}</code> ${escapeHtml(String(event.at ?? "").replace("T", " ").slice(0, 16))} msg ${escapeHtml(String(event.telegram_message_id ?? "0"))}`,
        );
      }
      lines.push("");
    }
    await ctx.reply(lines.join("\n"), { parse_mode: "HTML" }).catch(() => undefined);
  });

  const listByStatus = async (ctx: Context, status: "failed" | "uncertain"): Promise<void> => {
    await ctx.answerCallbackQuery().catch(() => undefined);
    const routes = await deps.forwardRoutes.all(100);
    const lines = [`${status === "failed" ? "❌" : "⚠️"} <b>${status} deliveries</b>`, ""];
    let found = 0;
    for (const route of routes) {
      const events = await deps.forwardEvents.recent(route.routeId, 10);
      for (const event of events) {
        if (String(event.status ?? "") !== status) continue;
        found += 1;
        lines.push(
          `· <code>${escapeHtml(route.routeId)}</code> msg ${escapeHtml(String(event.source_message_id ?? "0"))} → ${escapeHtml(String(event.dest_chat_id ?? ""))} ${escapeHtml(String(event.error ?? "").slice(0, 60))}`,
        );
      }
    }
    if (found === 0) lines.push("<i>none recorded</i>");
    lines.push("", "<i>An uncertain delivery may have landed. Verify in the destination before resending.</i>");
    await ctx.reply(lines.join("\n"), { parse_mode: "HTML" }).catch(() => undefined);
  };

  bot.callbackQuery("rl:f", async (ctx) => {
    if (!(await operatorGate(ctx))) return;
    await listByStatus(ctx, "failed");
  });

  bot.callbackQuery("rl:u", async (ctx) => {
    if (!(await operatorGate(ctx))) return;
    await listByStatus(ctx, "uncertain");
  });

  bot.callbackQuery("rl:D", async (ctx) => {
    if (!(await operatorGate(ctx))) return;
    await ctx.answerCallbackQuery({ text: "Pick a rule to delete." }).catch(() => undefined);
  });
}
