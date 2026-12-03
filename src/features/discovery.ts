// Automatic community discovery.
//
// When the bot is promoted in a channel or a group, Telegram sends my_chat_member. That
// is the only reliable, native signal that a community wants the bot, so registration
// starts there instead of asking anyone to copy a numeric id.
//
// Safety rules:
//   - Registration only ever happens when Telegram reports the bot as administrator and
//     its rights can be read. Anything else is recorded as a refusal, never assumed.
//   - Losing administrator status disconnects the community. Enforcement stays off.
//   - A notification is best effort: a person who never started the bot cannot be messaged.

import type { Composer, Context } from "grammy/web";
import type { BotDeps } from "../types";
import { isGroupType } from "../lib/telegram";
import { verifyBotPermissions } from "../lib/groups";
interface DiscoveryEvent {
  actorId: number | null;
  actorUsername: string | null;
  chatId: number | null;
  chatType: string | null;
  action: string;
  outcome: "allowed" | "denied";
  detail?: string;
}

export type DiscoveryAction = "register" | "disconnect" | "ignore";

/**
 * What to do about a membership change. Pure, so the decision is testable without Telegram.
 * Only an administrator or creator status counts as a reason to register.
 */
export function discoveryAction(
  chatType: string | undefined,
  oldStatus: string | undefined,
  newStatus: string | undefined,
): DiscoveryAction {
  const kind = String(chatType ?? "");
  const isCommunity = kind === "channel" || isGroupType(kind);
  if (!isCommunity) return "ignore";
  const next = String(newStatus ?? "");
  const previous = String(oldStatus ?? "");
  const promoted = next === "administrator" || next === "creator";
  const demoted = next === "left" || next === "kicked" || next === "member" || next === "restricted";
  if (promoted && previous !== next) return "register";
  if (demoted && (previous === "administrator" || previous === "creator")) return "disconnect";
  return "ignore";
}

/**
 * Discovery audit. deps.systemEvents needs an explicit kind, and a failure here must
 * never undo a registration that already happened, so it is recorded and swallowed.
 */
async function auditDiscovery(deps: BotDeps, event: DiscoveryEvent): Promise<void> {
  try {
    await deps.systemEvents({
      kind: "system",
      actorId: event.actorId,
      chatId: event.chatId,
      action: event.action,
      outcome: event.outcome,
      detail: event.detail ?? "",
    });
  } catch {
    // Audit is best effort; the registration itself already stands.
  }
}

export function registerCommunityDiscovery(bot: Composer<Context>, deps: BotDeps): void {
  bot.on("my_chat_member", async (ctx) => {
    const change = ctx.myChatMember;
    const chat = change?.chat;
    if (!chat) return;
    const action = discoveryAction(
      chat.type,
      (change.old_chat_member as { status?: string } | undefined)?.status,
      (change.new_chat_member as { status?: string } | undefined)?.status,
    );
    if (action === "ignore") return;

    const actorId = change.from.id;
    const isChannel = chat.type === "channel";

    if (action === "disconnect") {
      if (isChannel) await deps.channels.unregister(chat.id);
      else await deps.groups.unregisterGroup(chat.id, actorId);
      await auditDiscovery(deps, {
          actorId,
          actorUsername: change.from.username ?? null,
          chatId: chat.id,
          chatType: isChannel ? "channel" : "group",
          action: isChannel ? "channel.disconnect" : "group.disconnect",
          outcome: "allowed",
          detail: "bot lost administrator status",
        });
      return;
    }

    // register
    let memberCount: number | null = null;
    try {
      memberCount = await ctx.api.getChatMemberCount(chat.id);
    } catch {
      memberCount = null;
    }

    if (isChannel) {
      const rights = await verifyBotPermissions(ctx.api, chat.id, ctx.me.id);
      if (!rights.ok) {
        await auditDiscovery(deps, {
            actorId,
            actorUsername: change.from.username ?? null,
            chatId: chat.id,
            chatType: "channel",
            action: "channel.discovery",
            outcome: "denied",
            detail: rights.detail,
          });
        return;
      }
      const saved = await deps.channels.register({
        chatId: chat.id,
        title: chat.title ?? "",
        chatType: "channel",
        description: "",
        by: actorId,
        permissionsOk: rights.ok,
        permissionsDetail: rights.detail,
        memberCount: memberCount ?? 0,
      });
      await auditDiscovery(deps, {
          actorId,
          actorUsername: change.from.username ?? null,
          chatId: chat.id,
          chatType: "channel",
          action: "channel.discovery",
          outcome: saved ? "allowed" : "denied",
          detail: saved ? "registered automatically on promotion" : "registration failed",
        });
      if (saved) await offerPanel(ctx, actorId, chat.id, chat.title ?? "", "channel");
      return;
    }

    const rights = await verifyBotPermissions(ctx.api, chat.id, ctx.me.id);
    if (!rights.ok) return;
    const result = await deps.groups.registerGroup({
      chatId: chat.id,
      title: chat.title ?? "",
      chatType: chat.type,
      actorId,
      permissions: rights,
      memberCount,
    });
    await auditDiscovery(deps, {
        actorId,
        actorUsername: change.from.username ?? null,
        chatId: chat.id,
        chatType: "group",
        action: "group.discovery",
        outcome: result.created ? "allowed" : "allowed",
        detail: result.created ? "registered automatically on promotion" : "already registered, refreshed",
      });
    await offerPanel(ctx, actorId, chat.id, chat.title ?? "", "group");
  });
}

/** A private nudge with a real button. Best effort: the person may not have started the bot. */
async function offerPanel(
  ctx: Context,
  actorId: number,
  chatId: number,
  title: string,
  kind: "group" | "channel",
): Promise<void> {
  try {
    await ctx.api.sendMessage(
      actorId,
      `✅ <b>${title.replace(/[<>&]/g, "")}</b> is connected automatically.\n` +
        `Type: ${kind}\n<i>No id needed. Open the panel below or send /communities.</i>`,
      {
        parse_mode: "HTML",
        reply_markup: {
          inline_keyboard: [[{ text: "🩺 Open panel", callback_data: `cm:o:${chatId}` }]],
        },
      },
    );
  } catch {
    // A person who never started the bot cannot receive this. Registration still stands.
  }
}
