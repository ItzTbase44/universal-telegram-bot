// src/lib/fixtures.ts
var DEFAULT_USER = { id: 8435391488, is_bot: false, first_name: "Owner" };
function chatOf(options) {
  return options.chat ?? { id: options.from?.id ?? DEFAULT_USER.id, type: "private" };
}
function actorOf(options) {
  return options.from ?? DEFAULT_USER;
}
function nowSeconds(options) {
  return options.date ?? Math.floor(Date.now() / 1e3);
}
function commandEntity(text) {
  const token = text.split(/\s/)[0] ?? "";
  return { type: "bot_command", offset: 0, length: token.length };
}
function commandUpdate(text, options) {
  const body = text.startsWith("/") ? text : `/${text}`;
  return {
    update_id: options.updateId,
    message: {
      message_id: options.messageId ?? options.updateId,
      date: nowSeconds(options),
      chat: chatOf(options),
      from: actorOf(options),
      text: body,
      entities: [commandEntity(body)]
    }
  };
}
function messageUpdate(text, options) {
  return {
    update_id: options.updateId,
    message: {
      message_id: options.messageId ?? options.updateId,
      date: nowSeconds(options),
      chat: chatOf(options),
      from: actorOf(options),
      text
    }
  };
}
function editedMessageUpdate(text, options) {
  const base = messageUpdate(text, options);
  return { update_id: options.updateId, edited_message: { ...base.message, edit_date: nowSeconds(options) } };
}
function channelPostUpdate(text, options) {
  return {
    update_id: options.updateId,
    channel_post: {
      message_id: options.messageId ?? options.updateId,
      date: nowSeconds(options),
      chat: options.chat ?? { id: -1003911836508, type: "channel", title: "Channel" },
      text
    }
  };
}
function editedChannelPostUpdate(text, options) {
  const base = channelPostUpdate(text, options);
  return {
    update_id: options.updateId,
    edited_channel_post: { ...base.channel_post, edit_date: nowSeconds(options) }
  };
}
function callbackUpdate(data, options) {
  const chat = { id: options.chatId ?? actorOf(options).id, type: options.chatType ?? "private" };
  return {
    update_id: options.updateId,
    callback_query: {
      id: `cb-${options.updateId}`,
      from: actorOf(options),
      chat_instance: `ci-${options.updateId}`,
      data,
      message: {
        message_id: options.messageId ?? options.updateId,
        date: nowSeconds(options),
        chat,
        from: { id: 8844372626, is_bot: true, first_name: "ItzGCMbot" }
      }
    }
  };
}
function chatMemberUpdate(options) {
  const at = nowSeconds(options);
  const member = { id: options.userId, is_bot: false, first_name: "Member" };
  return {
    update_id: options.updateId,
    chat_member: {
      chat: options.chat ?? { id: -1009999999001, type: "supergroup", title: "Fixture" },
      from: member,
      date: at,
      old_chat_member: { status: options.oldStatus ?? "left", user: member },
      new_chat_member: { status: options.newStatus ?? "member", user: member, date: at }
    }
  };
}
function joinRequestUpdate(options) {
  return {
    update_id: options.updateId,
    chat_join_request: {
      chat: options.chat ?? { id: -1009999999001, type: "supergroup", title: "Fixture" },
      from: { id: options.userId, is_bot: false, first_name: "Requester" },
      user_chat_id: options.userId,
      date: nowSeconds(options),
      ...options.inviteLinkName ? { invite_link: { invite_link: "https://t.me/+fixture", creates_join_request: true, name: options.inviteLinkName } } : {}
    }
  };
}
function validateUpdate(update) {
  const problems = [];
  const add = (field, detail) => problems.push({ kind: "fixture-invalid", field, detail });
  if (typeof update.update_id !== "number" || !Number.isFinite(update.update_id)) add("update_id", "must be a finite number");
  const message = update.message ?? update.edited_message;
  const post = update.channel_post ?? update.edited_channel_post;
  const callback = update.callback_query;
  const member = update.chat_member ?? update.my_chat_member;
  const joinRequest = update.chat_join_request;
  if (!message && !post && !callback && !member && !joinRequest) add("update", "no supported update kind present");
  const text = typeof message?.text === "string" ? message.text : null;
  if (message && text && text.startsWith("/")) {
    const entities = Array.isArray(message.entities) ? message.entities : [];
    const command = entities.find((entity) => entity.type === "bot_command");
    if (!command) {
      add("message.entities", "command text without a bot_command entity would be silently unmatched");
    } else if (command.offset !== 0 || command.length !== commandEntity(text).length) {
      add("message.entities.bot_command", `offset/length must be 0/${commandEntity(text).length}`);
    }
  }
  if (message && (typeof message.message_id !== "number" || !message.chat || !message.from)) {
    add("message", "message_id, chat and from are required");
  }
  if (post && (typeof post.message_id !== "number" || !post.chat)) add("channel_post", "message_id and chat are required");
  if (callback && (typeof callback.data !== "string" || !callback.from)) add("callback_query", "data and from are required");
  if (member && (!member.chat || !member.new_chat_member)) add("chat_member", "chat and new_chat_member are required");
  if (joinRequest && (!joinRequest.chat || !joinRequest.from)) add("chat_join_request", "chat and from are required");
  return { ok: problems.length === 0, problems };
}
function assertValidUpdate(update) {
  const { ok, problems } = validateUpdate(update);
  if (!ok) throw new Error(`fixture-invalid: ${problems.map((problem) => `${problem.field}: ${problem.detail}`).join("; ")}`);
}
export {
  assertValidUpdate,
  callbackUpdate,
  channelPostUpdate,
  chatMemberUpdate,
  commandEntity,
  commandUpdate,
  editedChannelPostUpdate,
  editedMessageUpdate,
  joinRequestUpdate,
  messageUpdate,
  validateUpdate
};
