// NEXUS SUPPORT — tickets inside Telegram.
//
// A user opens a ticket, an authorised support admin answers it, and every status change is a
// confirmed write before it is reported. Ticket contents are visible only to the author and to
// holders of support.manage; the queue never lists other tenants' threads.
import type { Composer, Context } from "grammy/web";
import type { BotDeps } from "../types";
import { escapeHtml, denyIfNotOwner } from "../ui/guard";
import { can, parsePlatformRole } from "../lib/rbac";
import {
  SupportRepository, isOpenStatus, nextStatus, parseThread, type Ticket, type TicketStatus,
} from "../lib/support";

const NEW_TICKET_STATE = "support:new";
const REPLY_PREFIX = "support:reply:";

const STATUS_LABEL: Record<TicketStatus, string> = {
  OPEN: "🟡 OPEN",
  IN_PROGRESS: "🔵 IN PROGRESS",
  WAITING_FOR_USER: "🟠 WAITING FOR YOU",
  RESOLVED: "🟢 RESOLVED",
  CLOSED: "⚫ CLOSED",
};

export function registerSupportCommands(bot: Composer<Context>, deps: BotDeps): void {
  const repo = (): SupportRepository | null => (deps.support ? new SupportRepository(deps.support) : null);

  async function canManage(userId: number): Promise<boolean> {
    const profile = await deps.users.get(userId);
    return can(parsePlatformRole(profile?.role), "support.manage");
  }

  function threadText(ticket: Ticket, limit = 6): string {
    const messages = ticket.thread.slice(-limit);
    if (messages.length === 0) return "<i>No messages yet.</i>";
    return messages
      .map((message) => {
        const when = message.at ? message.at.slice(0, 16).replace("T", " ") : "";
        return `<b>${message.actorId}</b> · ${when}\n${escapeHtml(message.body)}`;
      })
      .join("\n\n");
  }

  function ticketView(ticket: Ticket, isStaff: boolean): { text: string; keyboard: Array<Array<{ text: string; callback_data: string }>> } {
    const rows: Array<Array<{ text: string; callback_data: string }>> = [];
    if (isStaff) {
      rows.push([{ text: "🙋 Assign to me", callback_data: `sp:as:${ticket.id}` }]);
      if (ticket.assignedTo !== null) rows.push([{ text: "↩️ Unassign", callback_data: `sp:ua:${ticket.id}` }]);
      rows.push([
        { text: `${ticket.priority === "HIGH" ? "• " : ""}🔴 High`, callback_data: `sp:pr:${ticket.id}:HIGH` },
        { text: `${ticket.priority === "NORMAL" ? "• " : ""}🟡 Normal`, callback_data: `sp:pr:${ticket.id}:NORMAL` },
        { text: `${ticket.priority === "LOW" ? "• " : ""}🟢 Low`, callback_data: `sp:pr:${ticket.id}:LOW` },
      ]);
      rows.push([{ text: "✍️ Reply", callback_data: `sp:r:${ticket.id}` }]);
      if (ticket.status !== "RESOLVED" && ticket.status !== "CLOSED") {
        rows.push([{ text: "✅ Resolve", callback_data: `sp:rs:${ticket.id}` }]);
      }
      if (ticket.status === "RESOLVED" || ticket.status === "CLOSED") {
        rows.push([{ text: "🔄 Reopen", callback_data: `sp:ro:${ticket.id}` }]);
      }
      if (ticket.status !== "CLOSED") rows.push([{ text: "⚫ Close", callback_data: `sp:cl:${ticket.id}` }]);
      rows.push([{ text: "🛠 Queue", callback_data: "sp:q" }]);
    } else {
      rows.push([{ text: "✍️ Reply", callback_data: `sp:r:${ticket.id}` }]);
      rows.push([{ text: "📋 My tickets", callback_data: "sp:my" }]);
    }
    return {
      text: [
        `🎫 <b>TICKET</b> <code>${ticket.id}</code>`,
        "",
        `<b>${escapeHtml(ticket.subject)}</b>`,
        `${STATUS_LABEL[ticket.status]} · priority ${ticket.priority}`,
        `opened by <code>${ticket.userId}</code>${ticket.assignedTo ? ` · assigned to <code>${ticket.assignedTo}</code>` : ""}`,
        "",
        "──────────",
        threadText(ticket),
      ].join("\n"),
      keyboard: rows,
    };
  }

  bot.command("support", async (ctx) => {
    if (ctx.chat?.type !== "private") {
      await ctx.reply("🎧 Support is a private-chat tool. Open a direct chat with me.");
      return;
    }
    const userId = ctx.from!.id;
    const staff = await canManage(userId);
    await ctx.reply(
      [
        "🎧 <b>NEXUS SUPPORT</b>",
        "",
        "Open a ticket and an administrator answers here, in Telegram.",
        "",
        "<i>Never send passwords, bot tokens or invite links in a ticket.</i>",
      ].join("\n"),
      {
        parse_mode: "HTML",
        reply_markup: {
          inline_keyboard: [
            [{ text: "🎫 New ticket", callback_data: "sp:new" }],
            [{ text: "📋 My tickets", callback_data: "sp:my" }],
            ...(staff ? [[{ text: "🛠 Support queue", callback_data: "sp:q" }]] : []),
          ],
        },
      },
    ).catch(() => undefined);
  });

  bot.callbackQuery("sp:new", async (ctx) => {
    const userId = ctx.from.id;
    await ctx.answerCallbackQuery().catch(() => undefined);
    await deps.users.setState(userId, NEW_TICKET_STATE);
    await ctx.editMessageText(
      [
        "🎫 <b>New ticket</b>",
        "",
        "Send your message now.",
        "First line becomes the subject, the rest becomes the description.",
        "",
        "<i>Send /cancel to stop.</i>",
      ].join("\n"),
      { parse_mode: "HTML" },
    ).catch(() => undefined);
  });

  bot.on("message:text", async (ctx, next) => {
    const userId = ctx.from?.id;
    if (!userId || ctx.chat?.type !== "private") return next();
    const text = ctx.message.text ?? "";
    if (text.startsWith("/")) return next();
    const profile = await deps.users.get(userId);
    if (profile?.state === NEW_TICKET_STATE) {
      const lines = text.split("\n").map((line) => line.trim()).filter(Boolean);
      const subject = (lines[0] ?? "Support request").slice(0, 120);
      const body = lines.slice(1).join("\n") || subject;
      const store = repo();
      if (!store) {
        await ctx.reply("🎧 Support storage is unavailable.");
        return;
      }
      const ticket = await store.create({ userId, subject, body });
      if (!ticket) {
        await ctx.reply("🎧 Could not open the ticket. Nothing was saved.");
        return;
      }
      await deps.users.clearState(userId);
      await ctx.reply(
        `🎫 Ticket <code>${ticket.id}</code> opened as ${STATUS_LABEL[ticket.status]}.\nAn administrator will answer here.`,
        { parse_mode: "HTML" },
      ).catch(() => undefined);
      // Owner notification only, bounded, and never containing the ticket body.
      for (const ownerId of deps.config.ownerIds.slice(0, 2)) {
        await ctx.api
          .sendMessage(ownerId, `🎧 New support ticket <code>${ticket.id}</code>: ${escapeHtml(ticket.subject)}`, { parse_mode: "HTML" })
          .catch(() => undefined);
      }
      return;
    }
    if (profile?.state?.startsWith(REPLY_PREFIX)) {
      const id = profile.state.slice(REPLY_PREFIX.length);
      const store = repo();
      if (!store) {
        await ctx.reply("🎧 Support storage is unavailable.");
        return;
      }
      const ticket = await store.get(id);
      if (!ticket) {
        await deps.users.clearState(userId);
        await ctx.reply("🎫 That ticket no longer exists.");
        return;
      }
      const staff = await canManage(userId);
      if (ticket.userId !== userId && !staff) {
        await deps.users.clearState(userId);
        await ctx.reply("⛔ You cannot reply to that ticket.");
        return;
      }
      const written = await store.append(id, { at: new Date().toISOString(), actorId: userId, body: text, internal: false });
      if (!written) {
        await ctx.reply("🎧 Reply not saved.");
        return;
      }
      const wanted: TicketStatus = staff ? "WAITING_FOR_USER" : "IN_PROGRESS";
      const moved = nextStatus(ticket.status, staff ? "wait" : "start");
      const applied = moved ? await store.setStatus(id, moved) : false;
      await deps.users.clearState(userId);
      await ctx.reply(`✍️ Reply saved on <code>${id}</code>${applied && moved ? ` · ${STATUS_LABEL[moved]}` : ""}.`, { parse_mode: "HTML" }).catch(() => undefined);
      const notify = staff ? ticket.userId : ticket.assignedTo ?? deps.config.ownerIds[0];
      if (notify && notify !== userId) {
        await ctx.api
          .sendMessage(notify, `🎧 New reply on ticket <code>${id}</code>.\nOpen /support to read it.`, { parse_mode: "HTML" })
          .catch(() => undefined);
      }
      void wanted;
      return;
    }
    return next();
  });

  bot.callbackQuery("sp:my", async (ctx) => {
    const store = repo();
    const tickets = store ? await store.byUser(ctx.from.id, 6) : [];
    await ctx.answerCallbackQuery().catch(() => undefined);
    const lines = ["📋 <b>MY TICKETS</b>", ""];
    if (tickets.length === 0) lines.push("<i>You have not opened a ticket yet.</i>");
    for (const ticket of tickets) {
      lines.push(`${STATUS_LABEL[ticket.status]} · <code>${ticket.id}</code>\n<i>${escapeHtml(ticket.subject)}</i>`);
    }
    const rows = tickets.slice(0, 5).map((ticket) => [{ text: `${ticket.status} · ${ticket.subject.slice(0, 24)}`, callback_data: `sp:v:${ticket.id}` }]);
    await ctx.editMessageText(lines.join("\n"), {
      parse_mode: "HTML",
      reply_markup: { inline_keyboard: [...rows, [{ text: "🎫 New ticket", callback_data: "sp:new" }]] },
    }).catch(() => undefined);
  });

  bot.callbackQuery("sp:q", async (ctx) => {
    if (!(await canManage(ctx.from.id))) {
      await ctx.answerCallbackQuery({ text: "Support admins only", show_alert: true }).catch(() => undefined);
      return;
    }
    const store = repo();
    const tickets = store ? await store.queue(8) : [];
    await ctx.answerCallbackQuery().catch(() => undefined);
    const lines = ["🛠 <b>SUPPORT QUEUE</b>", ""];
    if (tickets.length === 0) lines.push("<i>No open tickets.</i>");
    for (const ticket of tickets) {
      lines.push(`${STATUS_LABEL[ticket.status]} · <code>${ticket.id}</code> · <code>${ticket.userId}</code>\n<i>${escapeHtml(ticket.subject)}</i>`);
    }
    const rows = tickets.map((ticket) => [{ text: `${ticket.status} · ${ticket.subject.slice(0, 22)}`, callback_data: `sp:v:${ticket.id}` }]);
    await ctx.editMessageText(lines.join("\n"), {
      parse_mode: "HTML",
      reply_markup: { inline_keyboard: [...rows, [{ text: "🔄 Refresh", callback_data: "sp:q" }]] },
    }).catch(() => undefined);
  });

  // Priority changes and unassignment are staff actions on an existing ticket. Both write and then
  // read back, so a silent database rejection can never be reported as a change.
  bot.callbackQuery(/^sp:pr:([a-z0-9]+):(LOW|NORMAL|HIGH)$/, async (ctx) => {
    if (!(await canManage(ctx.from.id))) {
      return ctx.answerCallbackQuery({ text: "Support staff only", show_alert: true }).catch(() => undefined);
    }
    const ticketId = ctx.match[1]!;
    const priority = ctx.match[2]!;
    const before = await repo()?.get(ticketId) ?? null;
    if (!before) return ctx.answerCallbackQuery({ text: "Ticket not found", show_alert: true }).catch(() => undefined);
    try {
      await deps.support.update(ticketId, { priority, updated_by: ctx.from.id });
    } catch {
      return ctx.answerCallbackQuery({ text: "Not saved", show_alert: true }).catch(() => undefined);
    }
    const after = await repo()?.get(ticketId) ?? null;
    const ok = after?.priority === priority;
    await ctx.answerCallbackQuery({ text: ok ? `Priority ${priority}` : "Not confirmed" }).catch(() => undefined);
    if (!ok) return;
    await ctx.reply(`🎫 <b>${escapeHtml(after!.subject)}</b>\nPriority is now <b>${priority}</b>.`, { parse_mode: "HTML" }).catch(() => undefined);
  });

  bot.callbackQuery(/^sp:ua:([a-z0-9]+)$/, async (ctx) => {
    if (!(await canManage(ctx.from.id))) {
      return ctx.answerCallbackQuery({ text: "Support staff only", show_alert: true }).catch(() => undefined);
    }
    const ticketId = ctx.match[1]!;
    try {
      await deps.support.update(ticketId, { assigned_to: null, updated_by: ctx.from.id });
    } catch {
      return ctx.answerCallbackQuery({ text: "Not saved", show_alert: true }).catch(() => undefined);
    }
    const after = await repo()?.get(ticketId) ?? null;
    const ok = after !== null && after.assignedTo === null;
    await ctx.answerCallbackQuery({ text: ok ? "Unassigned" : "Not confirmed" }).catch(() => undefined);
    if (!ok) return;
    await ctx.reply("↩️ Ticket is unassigned.", { parse_mode: "HTML" }).catch(() => undefined);
  });

  // Search runs over the caller's visible tickets only: staff search the queue, users their own.
  bot.callbackQuery("sp:s", async (ctx) => {
    const staff = await canManage(ctx.from.id);
    await ctx.answerCallbackQuery().catch(() => undefined);
    await deps.users.setState(ctx.from.id, staff ? "support:search:staff" : "support:search:mine");
    await ctx.reply("🔎 Send a word or phrase from the ticket subject or messages.\n\n<i>/cancel to stop.</i>", { parse_mode: "HTML" }).catch(() => undefined);
  });

  bot.callbackQuery(/^sp:v:([a-z0-9]+)$/, async (ctx) => {
    const store = repo();
    const ticket = store ? await store.get(ctx.match[1]!) : null;
    if (!ticket) return ctx.answerCallbackQuery({ text: "Ticket not found", show_alert: true }).catch(() => undefined);
    const staff = await canManage(ctx.from.id);
    if (ticket.userId !== ctx.from.id && !staff) {
      return ctx.answerCallbackQuery({ text: "Not your ticket", show_alert: true }).catch(() => undefined);
    }
    await ctx.answerCallbackQuery().catch(() => undefined);
    const view = ticketView(ticket, staff);
    await ctx.editMessageText(view.text, { parse_mode: "HTML", reply_markup: { inline_keyboard: view.keyboard } }).catch(() => undefined);
  });

  bot.callbackQuery(/^sp:as:([a-z0-9]+)$/, async (ctx) => {
    if (!(await canManage(ctx.from.id))) return ctx.answerCallbackQuery({ text: "Support admins only", show_alert: true }).catch(() => undefined);
    const store = repo();
    if (!store) return ctx.answerCallbackQuery({ text: "Storage unavailable", show_alert: true }).catch(() => undefined);
    const ok = await store.assign(ctx.match[1]!, ctx.from.id);
    await ctx.answerCallbackQuery({ text: ok ? "Assigned to you" : "Assignment failed" }).catch(() => undefined);
    const ticket = await store.get(ctx.match[1]!);
    if (ok && ticket) {
      const view = ticketView(ticket, true);
      await ctx.editMessageText(view.text, { parse_mode: "HTML", reply_markup: { inline_keyboard: view.keyboard } }).catch(() => undefined);
    }
  });

  bot.callbackQuery(/^sp:r:([a-z0-9]+)$/, async (ctx) => {
    const store = repo();
    const ticket = store ? await store.get(ctx.match[1]!) : null;
    if (!ticket) return ctx.answerCallbackQuery({ text: "Ticket not found", show_alert: true }).catch(() => undefined);
    const staff = await canManage(ctx.from.id);
    if (ticket.userId !== ctx.from.id && !staff) {
      return ctx.answerCallbackQuery({ text: "Not your ticket", show_alert: true }).catch(() => undefined);
    }
    await ctx.answerCallbackQuery().catch(() => undefined);
    await deps.users.setState(ctx.from.id, `${REPLY_PREFIX}${ticket.id}`);
    await ctx.editMessageText(
      `✍️ <b>Reply to ${escapeHtml(ticket.subject)}</b>\n\nSend your message now. /cancel to stop.`,
      { parse_mode: "HTML" },
    ).catch(() => undefined);
  });

  const statusAction = (pattern: RegExp, action: "resolve" | "close" | "reopen", label: string) => {
    bot.callbackQuery(pattern, async (ctx) => {
      if (!(await canManage(ctx.from.id))) return ctx.answerCallbackQuery({ text: "Support admins only", show_alert: true }).catch(() => undefined);
      const store = repo();
      if (!store) return ctx.answerCallbackQuery({ text: "Storage unavailable", show_alert: true }).catch(() => undefined);
      const ticket = await store.get(ctx.match[1]!);
      if (!ticket) return ctx.answerCallbackQuery({ text: "Ticket not found", show_alert: true }).catch(() => undefined);
      const wanted = nextStatus(ticket.status, action);
      if (!wanted) return ctx.answerCallbackQuery({ text: `Cannot ${label} a ${ticket.status} ticket`, show_alert: true }).catch(() => undefined);
      const written = await store.setStatus(ticket.id, wanted);
      const verified = written ? await store.verifyStatus(ticket.id, wanted) : false;
      await ctx.answerCallbackQuery({ text: verified ? `${wanted}` : "Not confirmed" }).catch(() => undefined);
      if (!verified) return;
      await ctx.api
        .sendMessage(ticket.userId, `🎫 Ticket <code>${ticket.id}</code> is now ${STATUS_LABEL[wanted]}.`, { parse_mode: "HTML" })
        .catch(() => undefined);
      const updated = await store.get(ticket.id);
      if (updated) {
        const view = ticketView(updated, true);
        await ctx.editMessageText(view.text, { parse_mode: "HTML", reply_markup: { inline_keyboard: view.keyboard } }).catch(() => undefined);
      }
    });
  };

  statusAction(/^sp:rs:([a-z0-9]+)$/, "resolve", "resolve");
  statusAction(/^sp:cl:([a-z0-9]+)$/, "close", "close");
  statusAction(/^sp:ro:([a-z0-9]+)$/, "reopen", "reopen");

  bot.command("tickets", async (ctx) => {
    if (await denyIfNotOwner(deps, ctx, "/tickets")) return;
    const store = repo();
    const tickets = store ? await store.queue(10) : [];
    const open = tickets.filter((ticket) => isOpenStatus(ticket.status)).length;
    await ctx.reply(
      `🛠 <b>Support</b>\n\nOpen tickets: ${open}\n<i>Unreadable storage reports an empty queue, never a fabricated count.</i>`,
      { parse_mode: "HTML", reply_markup: { inline_keyboard: [[{ text: "Open queue", callback_data: "sp:q" }]] } },
    ).catch(() => undefined);
  });


  bot.on("message:text", async (ctx, next) => {
    const userId = ctx.from?.id;
    if (!userId || ctx.chat?.type !== "private") return next();
    const text = (ctx.message.text ?? "").trim();
    if (text === "" || text.startsWith("/")) return next();
    const profile = await deps.users.get(userId);
    const state = profile?.state ?? "";
    if (!state.startsWith("support:search:")) return next();
    const staff = state.endsWith(":staff");
    await deps.users.clearState(userId);
    let rows: Ticket[] = [];
    try {
      const store = repo();
      if (!store) throw new Error("no store");
      rows = staff ? await store.queue(100) : await store.byUser(userId, 100);
    } catch {
      await ctx.reply("🔎 Search is unavailable right now. Nothing was changed.").catch(() => undefined);
      return;
    }
    const needle = text.toLowerCase();
    const hits = rows.filter((ticket) =>
      ticket.subject.toLowerCase().includes(needle) ||
      parseThread((ticket as unknown as { thread?: string }).thread).some((entry) => entry.body.toLowerCase().includes(needle)),
    ).slice(0, 5);
    if (hits.length === 0) {
      await ctx.reply(`🔎 No tickets match <i>${escapeHtml(text)}</i>.`, { parse_mode: "HTML" }).catch(() => undefined);
      return;
    }
    await ctx.reply(`🔎 <b>${hits.length}</b> match(es) for <i>${escapeHtml(text)}</i>`, {
      parse_mode: "HTML",
      reply_markup: {
        inline_keyboard: hits.map((ticket) => [{ text: `${ticket.status} · ${ticket.subject.slice(0, 26)}`, callback_data: `sp:v:${ticket.id}` }]),
      },
    }).catch(() => undefined);
  });
}
