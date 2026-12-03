// src/lib/events.ts
var JOINABLE_FROM = /* @__PURE__ */ new Set(["left", "kicked", ""]);
function classifyMembership(oldStatus, newStatus, isBot) {
  const before = String(oldStatus ?? "").toLowerCase();
  const after = String(newStatus ?? "").toLowerCase();
  const base = { oldStatus: before, newStatus: after, userId: 0 };
  if (isBot) {
    return { ...base, kind: "bot", isJoin: false, reason: "the bot's own membership changed" };
  }
  if (after === "member" || after === "restricted") {
    if (JOINABLE_FROM.has(before)) {
      return { ...base, kind: "joined", isJoin: true, reason: `${before || "absent"} -> ${after}` };
    }
    if (before === "member" || before === "restricted") {
      return { ...base, kind: "status", isJoin: false, reason: `${before} -> ${after}` };
    }
    return { ...base, kind: "promoted", isJoin: false, reason: `${before} -> ${after}` };
  }
  if (after === "administrator" || after === "creator") {
    return { ...base, kind: "promoted", isJoin: false, reason: `${before || "absent"} -> ${after}` };
  }
  if (after === "left") return { ...base, kind: "left", isJoin: false, reason: "left the community" };
  if (after === "kicked") return { ...base, kind: "removed", isJoin: false, reason: "removed from the community" };
  return { ...base, kind: "status", isJoin: false, reason: `${before} -> ${after}` };
}
function transitionKey(chatId, userId, kind, atSeconds) {
  return `${chatId}:${userId}:${kind}:${Math.floor(atSeconds)}`;
}
function chatOf(record) {
  const chat = record?.chat;
  return {
    id: typeof chat?.id === "number" ? chat.id : null,
    type: typeof chat?.type === "string" ? chat.type : null
  };
}
function normalizeUpdate(update, now = Date.now()) {
  const updateId = typeof update.update_id === "number" ? update.update_id : null;
  const at = new Date(now).toISOString();
  const base = { updateId, at, correlationId: `u${updateId ?? "x"}`, status: "normalized" };
  const message = update.message;
  const edited = update.edited_message;
  const post = update.channel_post;
  const editedPost = update.edited_channel_post;
  const callback = update.callback_query;
  const member = update.chat_member;
  const myMember = update.my_chat_member;
  const joinRequest = update.chat_join_request;
  const fromOf = (record) => {
    const from = record?.from;
    return typeof from?.id === "number" ? from.id : null;
  };
  const idOf = (record) => typeof record?.message_id === "number" ? record.message_id : null;
  for (const [record, type] of [
    [message, "message"],
    [edited, "message.edited"],
    [post, "channel_post"],
    [editedPost, "channel_post.edited"]
  ]) {
    if (record) {
      const chat = chatOf(record);
      return { ...base, id: `${updateId ?? "x"}:${type}`, chatId: chat.id, chatType: chat.type, actorId: fromOf(record), type, messageId: idOf(record), reason: "" };
    }
  }
  if (callback) {
    const chat = chatOf(callback.message);
    return { ...base, id: `${updateId ?? "x"}:callback`, chatId: chat.id, chatType: chat.type, actorId: fromOf(callback), type: "callback", messageId: idOf(callback.message), reason: "" };
  }
  if (member || myMember) {
    const record = member ?? myMember;
    const chat = chatOf(record);
    const actor = record.from;
    return {
      ...base,
      id: `${updateId ?? "x"}:member`,
      chatId: chat.id,
      chatType: chat.type,
      actorId: typeof actor?.id === "number" ? actor.id : null,
      type: myMember ? "bot.membership" : "member.status",
      messageId: null,
      reason: ""
    };
  }
  if (joinRequest) {
    const chat = chatOf(joinRequest);
    return { ...base, id: `${updateId ?? "x"}:join_request`, chatId: chat.id, chatType: chat.type, actorId: fromOf(joinRequest), type: "join_request", messageId: null, reason: "" };
  }
  return { ...base, id: `${updateId ?? "x"}:unknown`, chatId: null, chatType: null, actorId: null, type: "system", messageId: null, status: "ignored", reason: "unsupported update type" };
}
export {
  classifyMembership,
  normalizeUpdate,
  transitionKey
};
