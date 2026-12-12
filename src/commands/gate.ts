// NEXUS GATE control center: join requests, approval policy and join-request invite links.
//
// A stored request is evidence, not proof that Telegram still has it pending. Approvals and
// rejections are journaled, executed once, and re-verified against live permissions first.
import type { Composer, Context } from "grammy/web";
import type { BotDeps } from "../types";
import { denyIfNotGroupStaff, escapeHtml } from "../ui/guard";
import { isGroupType } from "../lib/telegram";
import { newActionRef } from "../lib/journal";
import { keyStatus, revealInvite, revokeInvite, storeInvite } from "../lib/invite-crypto";
import {
  canAutoApprove,
  validateInviteOptions,
  type ApprovalPolicy,
  type GateSnapshot,
} from "../lib/gate";
import { contextLabel } from "../lib/test-isolation";

function render(snapshot: GateSnapshot): string {
  const lines = [
    "✅ <b>NEXUS GATE</b>",
    "",
    `<b>Approval policy</b> ${snapshot.policy === "auto" ? "AUTOMATIC" : "MANUAL REVIEW"}`,
    snapshot.policy === "auto"
      ? "<i>Automatic approval applies to new requests. Verification requirements still block it.</i>"
      : "<i>Every request waits for an administrator.</i>",
    "",
  ];
  if (snapshot.unavailable) {
    lines.push("⚠️ <b>Request store unavailable</b> — nothing can be listed right now.");
    return lines.join("\n");
  }
  lines.push(
    `<b>Pending</b> ${snapshot.requests.length}${snapshot.stale > 0 ? ` (${snapshot.stale} stale)` : ""}`,
    `<b>Decided</b> ${snapshot.approved} approved · ${snapshot.rejected} rejected`,
  );
  if (snapshot.empty) lines.push("<i>No join requests observed since GATE began recording.</i>");
  lines.push("", "<i>Only requests the bot actually observed are listed. Telegram does not expose history.</i>");
  return lines.join("\n");
}

function keyboard(snapshot: GateSnapshot) {
  return {
    inline_keyboard: [
      [{ text: `📥 Pending (${snapshot.requests.length})`, callback_data: "ga:l" }],
      [{ text: `⚙️ Policy: ${snapshot.policy === "auto" ? "automatic" : "manual"}`, callback_data: "ga:p" }],
      [{ text: "🔗 Create join-request link", callback_data: "ga:n" }],
      [{ text: "⬅️ Back", callback_data: "ga:o" }],
    ],
  };
}

export function registerGateCommands(bot: Composer<Context>, deps: BotDeps): void {
  const load = (chatId: number) => deps.gate.snapshot(chatId, Date.now());

  bot.command("gate", async (ctx) => {
    const chatId = ctx.chat?.id;
    if (!chatId || !isGroupType(ctx.chat?.type)) {
      await ctx.reply("✅ /gate works inside a registered group.").catch(() => undefined);
      return;
    }
    if (await denyIfNotGroupStaff(deps, ctx, "/gate")) return;
    const snapshot = await load(chatId);
    await ctx.reply(render(snapshot), { parse_mode: "HTML", reply_markup: keyboard(snapshot) }).catch(() => undefined);
  });

  // A join request is recorded as evidence. Automatic approval only runs when an administrator
  // has explicitly chosen the automatic policy.
  bot.on("chat_join_request", async (ctx) => {
    const chatId = ctx.chat?.id;
    if (!chatId || !isGroupType(ctx.chat?.type)) return;
    const userId = ctx.from?.id;
    if (!userId) return;
    const at = new Date().toISOString();
    const linkName = ctx.chatJoinRequest.invite_link?.name ?? null;

    const recorded = await deps.gate.record({ chatId, userId, at, linkName });
    if (!recorded) deps.log.warn("join request could not be recorded", { chat: chatId });

    const snapshot = await load(chatId);
    if (snapshot.unavailable) return;

    const decision = canAutoApprove(snapshot.policy, {
      requireVerification: false,
      verified: false,
      stale: false,
    });
    if (!decision.approved) {
      for (const ownerId of deps.config.ownerIds) {
        await ctx.api
          .sendMessage(ownerId, `✅ Join request in ${escapeHtml(ctx.chat.title ?? "a community")} — review with /gate.`)
          .catch(() => undefined);
      }
      return;
    }

    const outcome = await deps.journal.run(
      {
        actionRef: newActionRef("ga"),
        updateId: Number(ctx.update.update_id ?? 0),
        actorId: userId,
        chatId,
        engine: "gate",
        actionType: "gate.approve",
        args: { userId, policy: snapshot.policy, automatic: true },
        risk: "material",
        authStatus: "policy:auto",
        idempotencyKey: `gate:approve:${chatId}:${userId}`,
      },
      () => ctx.api.approveChatJoinRequest(chatId, userId),
    );
    if (outcome.ok) {
      await deps.gate.decide({ chatId, userId, decision: "approved", actorId: null, at: new Date().toISOString() });
    } else if (outcome.state === "UNCERTAIN") {
      deps.log.warn("automatic approval uncertain", { chat: chatId, user: userId });
    }
  });

  bot.callbackQuery("ga:o", async (ctx) => {
    const chatId = ctx.chat?.id ?? ctx.callbackQuery.message?.chat.id;
    if (!chatId || !isGroupType(ctx.callbackQuery.message?.chat.type)) return ctx.answerCallbackQuery().catch(() => undefined);
    if (await denyIfNotGroupStaff(deps, ctx, "gate")) return;
    const snapshot = await load(chatId);
    await ctx.answerCallbackQuery().catch(() => undefined);
    await ctx.editMessageText(render(snapshot), { parse_mode: "HTML", reply_markup: keyboard(snapshot) }).catch(() => undefined);
  });

  bot.callbackQuery("ga:l", async (ctx) => {
    const chatId = ctx.chat?.id ?? ctx.callbackQuery.message?.chat.id;
    if (!chatId || !isGroupType(ctx.callbackQuery.message?.chat.type)) return ctx.answerCallbackQuery().catch(() => undefined);
    if (await denyIfNotGroupStaff(deps, ctx, "pending requests")) return;
    const snapshot = await load(chatId);
    await ctx.answerCallbackQuery().catch(() => undefined);
    if (snapshot.unavailable) {
      await ctx.editMessageText("⚠️ The request store is unavailable. Nothing can be listed.", {
        reply_markup: { inline_keyboard: [[{ text: "⬅️ Back", callback_data: "ga:o" }]] },
      }).catch(() => undefined);
      return;
    }
    if (snapshot.requests.length === 0) {
      await ctx.editMessageText("📥 No pending join requests were observed for this community.", {
        reply_markup: { inline_keyboard: [[{ text: "⬅️ Back", callback_data: "ga:o" }]] },
      }).catch(() => undefined);
      return;
    }
    const rows = snapshot.requests.slice(0, 5).map((request) => {
      const age = Math.max(0, Math.round((Date.now() - Date.parse(request.at)) / 60000));
      return [
        { text: `✅ ${request.userId}`, callback_data: `ga:a:${request.userId}` },
        { text: `⛔ ${request.userId}`, callback_data: `ga:r:${request.userId}` },
        { text: `${age}m${request.stale ? " stale" : ""}${request.linkName ? ` · ${request.linkName}` : ""}`, callback_data: "ga:noop" },
      ];
    });
    await ctx.editMessageText(
      `📥 <b>Pending join requests</b> (${snapshot.requests.length})\n<i>${contextLabel(chatId)}</i>\n\n` +
        "<i>Approve or reject per request. Telegram may already have a decision from another administrator; a refusal is reported, not retried.</i>",
      { parse_mode: "HTML", reply_markup: { inline_keyboard: [...rows, [{ text: "⬅️ Back", callback_data: "ga:o" }]] } },
    ).catch(() => undefined);
  });

  bot.callbackQuery("ga:noop", async (ctx) => {
    await ctx.answerCallbackQuery().catch(() => undefined);
  });

  const decide = (kind: "approve" | "reject") => async (ctx: Context & { match: RegExpMatchArray }) => {
    const chatId = ctx.chat?.id ?? ctx.callbackQuery?.message?.chat.id;
    if (!chatId || !isGroupType(ctx.callbackQuery?.message?.chat.type)) return ctx.answerCallbackQuery().catch(() => undefined);
    if (await denyIfNotGroupStaff(deps, ctx, `gate ${kind}`)) return;
    const userId = Number(ctx.match[1]);
    if (!Number.isFinite(userId)) return ctx.answerCallbackQuery({ text: "Unknown request" }).catch(() => undefined);

    const outcome = await deps.journal.run(
      {
        actionRef: newActionRef("ga"),
        updateId: Number(ctx.update.update_id ?? 0),
        actorId: ctx.from?.id ?? null,
        chatId,
        engine: "gate",
        actionType: kind === "approve" ? "gate.approve" : "gate.reject",
        args: { userId },
        risk: "material",
        authStatus: "verified",
        idempotencyKey: `gate:${kind}:${chatId}:${userId}`,
      },
      () => (kind === "approve" ? ctx.api.approveChatJoinRequest(chatId, userId) : ctx.api.declineChatJoinRequest(chatId, userId)),
    );

    if (outcome.ok) {
      await deps.gate.decide({
        chatId,
        userId,
        decision: kind === "approve" ? "approved" : "rejected",
        actorId: ctx.from?.id ?? null,
        at: new Date().toISOString(),
      });
    }
    const message = outcome.ok
      ? kind === "approve"
        ? `✅ Request from ${userId} approved.`
        : `⛔ Request from ${userId} rejected.`
      : outcome.state === "UNCERTAIN"
        ? "⚠️ Outcome uncertain. Telegram may have processed it. Check the group before retrying; nothing was resent."
        : outcome.state === "REFUSED"
          ? "This request was already decided. Nothing was sent again."
          : "⛔ Telegram refused the action. The request may already be decided or expired.";
    await ctx.answerCallbackQuery({ text: outcome.ok ? "Done" : "Not executed" }).catch(() => undefined);
    await ctx.reply(message).catch(() => undefined);
  };

  bot.callbackQuery(/^ga:a:(\d+)$/, decide("approve") as never);
  bot.callbackQuery(/^ga:r:(\d+)$/, decide("reject") as never);

  bot.callbackQuery("ga:p", async (ctx) => {
    const chatId = ctx.chat?.id ?? ctx.callbackQuery.message?.chat.id;
    if (!chatId || !isGroupType(ctx.callbackQuery.message?.chat.type)) return ctx.answerCallbackQuery().catch(() => undefined);
    if (await denyIfNotGroupStaff(deps, ctx, "approval policy")) return;
    const snapshot = await load(chatId);
    await ctx.answerCallbackQuery().catch(() => undefined);
    await ctx.editMessageText(
      `⚙️ <b>Approval policy</b> — now ${snapshot.policy === "auto" ? "AUTOMATIC" : "MANUAL REVIEW"}\n\n` +
        "<b>Manual</b> — every request waits for an administrator.\n" +
        "<b>Automatic</b> — new requests are approved by the bot and journaled.\n\n" +
        "<i>Automatic approval stays off unless an administrator selects it here.</i>",
      {
        parse_mode: "HTML",
        reply_markup: {
          inline_keyboard: [
            [{ text: "Manual review", callback_data: "ga:s:manual" }],
            [{ text: "Automatic approval", callback_data: "ga:s:auto" }],
            [{ text: "⬅️ Back", callback_data: "ga:o" }],
          ],
        },
      },
    ).catch(() => undefined);
  });

  bot.callbackQuery(/^ga:s:(manual|auto)$/, async (ctx) => {
    const chatId = ctx.chat?.id ?? ctx.callbackQuery.message?.chat.id;
    if (!chatId || !isGroupType(ctx.callbackQuery.message?.chat.type)) return ctx.answerCallbackQuery().catch(() => undefined);
    if (await denyIfNotGroupStaff(deps, ctx, "approval policy")) return;
    const policy = (ctx.match[1] === "auto" ? "auto" : "manual") as ApprovalPolicy;
    const saved = await deps.gate.setPolicy(chatId, policy, ctx.from?.id ?? null);
    await ctx.answerCallbackQuery({ text: saved ? "Saved" : "Could not save" }).catch(() => undefined);
    await ctx.editMessageText(
      saved
        ? `✅ Approval policy is now <b>${policy === "auto" ? "AUTOMATIC" : "MANUAL REVIEW"}</b>.`
        : "⛔ The policy could not be saved. Nothing changed.",
      { parse_mode: "HTML", reply_markup: { inline_keyboard: [[{ text: "⬅️ Back", callback_data: "ga:o" }]] } },
    ).catch(() => undefined);
  });

  bot.callbackQuery("ga:n", async (ctx) => {
    const chatId = ctx.chat?.id ?? ctx.callbackQuery.message?.chat.id;
    if (!chatId || !isGroupType(ctx.callbackQuery.message?.chat.type)) return ctx.answerCallbackQuery().catch(() => undefined);
    if (await denyIfNotGroupStaff(deps, ctx, "invite link")) return;
    const name = `gate-${new Date().toISOString().slice(0, 10)}`;
    const valid = validateInviteOptions({ name, createsJoinRequest: true });
    if (!valid.ok) {
      await ctx.answerCallbackQuery({ text: valid.reason }).catch(() => undefined);
      return;
    }
    const outcome = await deps.journal.run(
      {
        actionRef: newActionRef("gl"),
        updateId: Number(ctx.update.update_id ?? 0),
        actorId: ctx.from?.id ?? null,
        chatId,
        engine: "gate",
        actionType: "gate.invite.create",
        args: { name, createsJoinRequest: true },
        risk: "material",
        authStatus: "verified",
        idempotencyKey: `gate:invite:${chatId}:${name}`,
      },
      () => ctx.api.createChatInviteLink(chatId, { name, creates_join_request: true }),
    );
    await ctx.answerCallbackQuery().catch(() => undefined);
    if (!outcome.ok) {
      await ctx.reply(
        outcome.state === "UNCERTAIN"
          ? "⚠️ Invite link creation is uncertain. Check the invite links in the group before trying again."
          : "⛔ Telegram refused to create the link. The bot needs the invite-users right.",
      ).catch(() => undefined);
      return;
    }
    const link = outcome.value as { invite_link?: string };
    const cryptoStatus = keyStatus();
    if (!cryptoStatus.available) {
      // No encryption key: nothing is persisted, so the link is shown once and forgotten.
      await ctx.reply(
        `🔗 Join-request link created (name <code>${escapeHtml(name)}</code>).\n` +
          `<code>${escapeHtml(link.invite_link ?? "")}</code>\n\n` +
          "<i>This link is shown once and is not stored by the bot. Anyone who joins through it appears under Pending.</i>",
        { parse_mode: "HTML" },
      ).catch(() => undefined);
      return;
    }
    const stored = await storeInvite(deps.inviteLinks, {
      chatId,
      name,
      link: link.invite_link ?? "",
      createdBy: ctx.from?.id ?? 0,
    });
    await ctx.reply(
      stored.ok
        ? `🔗 Join-request link created (name <code>${escapeHtml(name)}</code>).\n` +
          `Reference <code>${escapeHtml(stored.ref)}</code>\n\n` +
          "<i>The link is stored encrypted with AES-256-GCM. Use Show to reveal it and Revoke to disable the record.</i>"
        : `🔗 Join-request link created (name <code>${escapeHtml(name)}</code>).\n` +
          `<code>${escapeHtml(link.invite_link ?? "")}</code>\n\n` +
          `<i>Not stored: ${escapeHtml(stored.reason)}. Copy it now.</i>`,
      {
        parse_mode: "HTML",
        reply_markup: stored.ok
          ? { inline_keyboard: [[{ text: "👁 Show link", callback_data: `ga:show:${stored.ref}` }, { text: "🚫 Revoke", callback_data: `ga:rev:${stored.ref}` }]] }
          : undefined,
      },
    ).catch(() => undefined);
  });

  // Reveal and revoke operate on the encrypted record, always inside the owning community.
  bot.callbackQuery(/^ga:(show|rev):([a-z0-9]+)$/, async (ctx) => {
    const chatId = ctx.chat?.id ?? ctx.callbackQuery.message?.chat.id;
    const scope = ctx.callbackQuery.message?.chat.type;
    if (!chatId || !scope || !isGroupType(scope)) return ctx.answerCallbackQuery().catch(() => undefined);
    if (await denyIfNotGroupStaff(deps, ctx, "invite link")) return;
    const action = ctx.match[1] ?? "";
    const ref = ctx.match[2] ?? "";
    if (action === "show") {
      const revealed = await revealInvite(deps.inviteLinks, ref, chatId);
      await ctx.answerCallbackQuery({ text: revealed.ok ? "Revealed" : revealed.reason }).catch(() => undefined);
      await ctx.reply(
        revealed.ok
          ? `🔗 <code>${escapeHtml(revealed.link)}</code>\n\n<i>Revealed for this administrator only.</i>`
          : `⛔ ${escapeHtml(revealed.reason)}`,
        { parse_mode: "HTML" },
      ).catch(() => undefined);
      return;
    }
    const revoked = await revokeInvite(deps.inviteLinks, ref, chatId, ctx.from?.id ?? 0);
    await ctx.answerCallbackQuery({ text: revoked.ok ? "Revoked" : revoked.reason }).catch(() => undefined);
    await ctx.reply(
      revoked.ok ? "🚫 Invite record revoked. The stored link can no longer be revealed." : `⛔ ${escapeHtml(revoked.reason)}`,
      { parse_mode: "HTML" },
    ).catch(() => undefined);
  });
}
