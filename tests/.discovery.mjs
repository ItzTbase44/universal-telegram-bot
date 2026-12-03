// src/lib/telegram.ts
function isGroupType(type) {
  return type === "group" || type === "supergroup";
}

// src/lib/groups.ts
async function verifyBotPermissions(api, chatId, botId) {
  try {
    const member = await api.getChatMember(chatId, botId);
    const status = String(member.status ?? "unknown");
    if (status !== "administrator" && status !== "creator") {
      return {
        ok: false,
        status,
        canDelete: false,
        canRestrict: false,
        detail: `bot is ${status}, not an administrator`
      };
    }
    const canDelete = member.can_delete_messages === true;
    const canRestrict = member.can_restrict_members === true;
    const missing = [];
    if (!canDelete) missing.push("delete messages");
    if (!canRestrict) missing.push("restrict members");
    return {
      ok: missing.length === 0,
      status,
      canDelete,
      canRestrict,
      detail: missing.length === 0 ? "administrator with required rights" : `missing: ${missing.join(", ")}`
    };
  } catch (error) {
    return {
      ok: false,
      status: "unknown",
      canDelete: false,
      canRestrict: false,
      detail: `permission check failed: ${String(error).slice(0, 120)}`
    };
  }
}

// src/features/discovery.ts
function discoveryAction(chatType, oldStatus, newStatus) {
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
async function auditDiscovery(deps, event) {
  try {
    await deps.systemEvents({
      kind: "system",
      actorId: event.actorId,
      chatId: event.chatId,
      action: event.action,
      outcome: event.outcome,
      detail: event.detail ?? ""
    });
  } catch {
  }
}
function registerCommunityDiscovery(bot, deps) {
  bot.on("my_chat_member", async (ctx) => {
    const change = ctx.myChatMember;
    const chat = change?.chat;
    if (!chat) return;
    const action = discoveryAction(
      chat.type,
      change.old_chat_member?.status,
      change.new_chat_member?.status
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
        detail: "bot lost administrator status"
      });
      return;
    }
    let memberCount = null;
    try {
      memberCount = await ctx.api.getChatMemberCount(chat.id);
    } catch {
      memberCount = null;
    }
    if (isChannel) {
      const rights2 = await verifyBotPermissions(ctx.api, chat.id, ctx.me.id);
      if (!rights2.ok) {
        await auditDiscovery(deps, {
          actorId,
          actorUsername: change.from.username ?? null,
          chatId: chat.id,
          chatType: "channel",
          action: "channel.discovery",
          outcome: "denied",
          detail: rights2.detail
        });
        return;
      }
      const saved = await deps.channels.register({
        chatId: chat.id,
        title: chat.title ?? "",
        chatType: "channel",
        description: "",
        by: actorId,
        permissionsOk: rights2.ok,
        permissionsDetail: rights2.detail,
        memberCount: memberCount ?? 0
      });
      await auditDiscovery(deps, {
        actorId,
        actorUsername: change.from.username ?? null,
        chatId: chat.id,
        chatType: "channel",
        action: "channel.discovery",
        outcome: saved ? "allowed" : "denied",
        detail: saved ? "registered automatically on promotion" : "registration failed"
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
      memberCount
    });
    await auditDiscovery(deps, {
      actorId,
      actorUsername: change.from.username ?? null,
      chatId: chat.id,
      chatType: "group",
      action: "group.discovery",
      outcome: result.created ? "allowed" : "allowed",
      detail: result.created ? "registered automatically on promotion" : "already registered, refreshed"
    });
    await offerPanel(ctx, actorId, chat.id, chat.title ?? "", "group");
  });
}
async function offerPanel(ctx, actorId, chatId, title, kind) {
  try {
    await ctx.api.sendMessage(
      actorId,
      `\u2705 <b>${title.replace(/[<>&]/g, "")}</b> is connected automatically.
Type: ${kind}
<i>No id needed. Open the panel below or send /communities.</i>`,
      {
        parse_mode: "HTML",
        reply_markup: {
          inline_keyboard: [[{ text: "\u{1FA7A} Open panel", callback_data: `cm:o:${chatId}` }]]
        }
      }
    );
  } catch {
  }
}
export {
  discoveryAction,
  registerCommunityDiscovery
};
