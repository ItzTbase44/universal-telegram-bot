// Canonical Telegram update fixtures for integration tests and controlled live probes.
//
// grammY matches bot.command() through the bot_command entity, so a command message without
// that entity is silently unmatched. A missing side effect then looks exactly like a broken
// handler, which is how a fixture defect once cost a whole investigation. These builders make
// the entity impossible to forget, and validateUpdate() classifies a malformed fixture as a
// fixture problem instead of a production one.

export type FixtureChat = { id: number; type: "private" | "group" | "supergroup" | "channel"; title?: string };
export type FixtureUser = { id: number; is_bot?: boolean; first_name?: string; username?: string };

export interface BaseOptions {
  updateId: number;
  messageId?: number;
  date?: number;
  from?: FixtureUser;
  chat?: FixtureChat;
}

const DEFAULT_USER: FixtureUser = { id: 8435391488, is_bot: false, first_name: "Owner" };

function chatOf(options: BaseOptions): FixtureChat {
  return options.chat ?? { id: options.from?.id ?? DEFAULT_USER.id, type: "private" };
}

function actorOf(options: BaseOptions): FixtureUser {
  return options.from ?? DEFAULT_USER;
}

function nowSeconds(options: BaseOptions): number {
  return options.date ?? Math.floor(Date.now() / 1000);
}

/** "/name" or "/name@Bot arg" with the entity length Telegram itself would send. */
export function commandEntity(text: string): { type: "bot_command"; offset: number; length: number } {
  const token = text.split(/\s/)[0] ?? "";
  return { type: "bot_command", offset: 0, length: token.length };
}

export function commandUpdate(text: string, options: BaseOptions): Record<string, unknown> {
  const body = text.startsWith("/") ? text : `/${text}`;
  return {
    update_id: options.updateId,
    message: {
      message_id: options.messageId ?? options.updateId,
      date: nowSeconds(options),
      chat: chatOf(options),
      from: actorOf(options),
      text: body,
      entities: [commandEntity(body)],
    },
  };
}

export function messageUpdate(text: string, options: BaseOptions): Record<string, unknown> {
  return {
    update_id: options.updateId,
    message: {
      message_id: options.messageId ?? options.updateId,
      date: nowSeconds(options),
      chat: chatOf(options),
      from: actorOf(options),
      text,
    },
  };
}

export function editedMessageUpdate(text: string, options: BaseOptions): Record<string, unknown> {
  const base = messageUpdate(text, options) as { message: Record<string, unknown> };
  return { update_id: options.updateId, edited_message: { ...base.message, edit_date: nowSeconds(options) } };
}

export function channelPostUpdate(text: string, options: BaseOptions): Record<string, unknown> {
  return {
    update_id: options.updateId,
    channel_post: {
      message_id: options.messageId ?? options.updateId,
      date: nowSeconds(options),
      chat: options.chat ?? { id: -1003911836508, type: "channel", title: "Channel" },
      text,
    },
  };
}

export function editedChannelPostUpdate(text: string, options: BaseOptions): Record<string, unknown> {
  const base = channelPostUpdate(text, options) as { channel_post: Record<string, unknown> };
  return {
    update_id: options.updateId,
    edited_channel_post: { ...base.channel_post, edit_date: nowSeconds(options) },
  };
}

export function callbackUpdate(data: string, options: BaseOptions & { chatId?: number; chatType?: FixtureChat["type"] }): Record<string, unknown> {
  const chat: FixtureChat = { id: options.chatId ?? actorOf(options).id, type: options.chatType ?? "private" };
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
        from: { id: 8844372626, is_bot: true, first_name: "ItzGCMbot" },
      },
    },
  };
}

export function chatMemberUpdate(
  options: BaseOptions & { userId: number; oldStatus?: string; newStatus?: string },
): Record<string, unknown> {
  const at = nowSeconds(options);
  const member = { id: options.userId, is_bot: false, first_name: "Member" };
  return {
    update_id: options.updateId,
    chat_member: {
      chat: options.chat ?? { id: -1009999999001, type: "supergroup", title: "Fixture" },
      from: member,
      date: at,
      old_chat_member: { status: options.oldStatus ?? "left", user: member },
      new_chat_member: { status: options.newStatus ?? "member", user: member, date: at },
    },
  };
}

export function joinRequestUpdate(
  options: BaseOptions & { userId: number; inviteLinkName?: string },
): Record<string, unknown> {
  return {
    update_id: options.updateId,
    chat_join_request: {
      chat: options.chat ?? { id: -1009999999001, type: "supergroup", title: "Fixture" },
      from: { id: options.userId, is_bot: false, first_name: "Requester" },
      user_chat_id: options.userId,
      date: nowSeconds(options),
      ...(options.inviteLinkName
        ? { invite_link: { invite_link: "https://t.me/+fixture", creates_join_request: true, name: options.inviteLinkName } }
        : {}),
    },
  };
}

export interface FixtureProblem {
  kind: "fixture-invalid";
  field: string;
  detail: string;
}

/**
 * Classifies a synthetic update before it is sent. Anything reported here is a fixture defect,
 * never evidence about production behaviour.
 */
export function validateUpdate(update: Record<string, unknown>): { ok: boolean; problems: FixtureProblem[] } {
  const problems: FixtureProblem[] = [];
  const add = (field: string, detail: string) => problems.push({ kind: "fixture-invalid", field, detail });

  if (typeof update.update_id !== "number" || !Number.isFinite(update.update_id)) add("update_id", "must be a finite number");

  const message = (update.message ?? update.edited_message) as Record<string, unknown> | undefined;
  const post = (update.channel_post ?? update.edited_channel_post) as Record<string, unknown> | undefined;
  const callback = update.callback_query as Record<string, unknown> | undefined;
  const member = (update.chat_member ?? update.my_chat_member) as Record<string, unknown> | undefined;
  const joinRequest = update.chat_join_request as Record<string, unknown> | undefined;

  if (!message && !post && !callback && !member && !joinRequest) add("update", "no supported update kind present");

  const text = typeof message?.text === "string" ? message.text : null;
  if (message && text && text.startsWith("/")) {
    const entities = Array.isArray(message.entities) ? (message.entities as Array<Record<string, unknown>>) : [];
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

/** Throws before a malformed fixture can be mistaken for a production defect. */
export function assertValidUpdate(update: Record<string, unknown>): void {
  const { ok, problems } = validateUpdate(update);
  if (!ok) throw new Error(`fixture-invalid: ${problems.map((problem) => `${problem.field}: ${problem.detail}`).join("; ")}`);
}
