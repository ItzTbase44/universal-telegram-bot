// Central event intelligence: one normalized shape for every supported Telegram update, so
// engines subscribe to internal events instead of reaching into raw update objects.
//
// Only identifiers and timestamps are kept. Message text is never copied into a normalized
// event, because most engines do not need it and storing it would be a privacy cost with no
// security benefit.

export type EventType =
  | "message"
  | "message.edited"
  | "channel_post"
  | "channel_post.edited"
  | "member.joined"
  | "member.left"
  | "member.removed"
  | "member.status"
  | "member.promoted"
  | "bot.membership"
  | "join_request"
  | "callback"
  | "security.incident"
  | "config.change"
  | "system";

export interface NormalizedEvent {
  /** Stable per-update reference: Telegram's update id plus the event type. */
  id: string;
  updateId: number | null;
  chatId: number | null;
  chatType: string | null;
  actorId: number | null;
  type: EventType;
  at: string;
  messageId: number | null;
  correlationId: string;
  status: "normalized" | "ignored";
  reason: string;
}

export type MembershipKind = "joined" | "left" | "removed" | "status" | "promoted" | "bot";

export interface MembershipTransition {
  kind: MembershipKind;
  userId: number;
  isJoin: boolean;
  oldStatus: string;
  newStatus: string;
  reason: string;
}

const JOINABLE_FROM = new Set(["left", "kicked", ""]);

/**
 * A join is only a join when the member was actually outside the community before. An
 * administrator promotion, a permission change or a restriction lift is not a new member, and
 * counting them would make a raid assessment fire on ordinary administration.
 */
export function classifyMembership(
  oldStatus: string,
  newStatus: string,
  isBot: boolean,
): MembershipTransition {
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

/** Dedupe key for a membership transition. Overlapping updates for one change collapse to one. */
export function transitionKey(chatId: number, userId: number, kind: string, atSeconds: number): string {
  return `${chatId}:${userId}:${kind}:${Math.floor(atSeconds)}`;
}

function chatOf(record: Record<string, unknown> | undefined): { id: number | null; type: string | null } {
  const chat = record?.chat as Record<string, unknown> | undefined;
  return {
    id: typeof chat?.id === "number" ? chat.id : null,
    type: typeof chat?.type === "string" ? chat.type : null,
  };
}

/**
 * Normalizes one raw update. Anything unrecognized is reported as ignored with a reason rather
 * than silently dropped, so a missing update type is visible instead of invisible.
 */
export function normalizeUpdate(update: Record<string, unknown>, now = Date.now()): NormalizedEvent {
  const updateId = typeof update.update_id === "number" ? update.update_id : null;
  const at = new Date(now).toISOString();
  const base = { updateId, at, correlationId: `u${updateId ?? "x"}`, status: "normalized" as const };

  const message = update.message as Record<string, unknown> | undefined;
  const edited = update.edited_message as Record<string, unknown> | undefined;
  const post = update.channel_post as Record<string, unknown> | undefined;
  const editedPost = update.edited_channel_post as Record<string, unknown> | undefined;
  const callback = update.callback_query as Record<string, unknown> | undefined;
  const member = update.chat_member as Record<string, unknown> | undefined;
  const myMember = update.my_chat_member as Record<string, unknown> | undefined;
  const joinRequest = update.chat_join_request as Record<string, unknown> | undefined;

  const fromOf = (record: Record<string, unknown> | undefined): number | null => {
    const from = record?.from as Record<string, unknown> | undefined;
    return typeof from?.id === "number" ? from.id : null;
  };
  const idOf = (record: Record<string, unknown> | undefined): number | null =>
    typeof record?.message_id === "number" ? record.message_id : null;

  for (const [record, type] of [
    [message, "message"],
    [edited, "message.edited"],
    [post, "channel_post"],
    [editedPost, "channel_post.edited"],
  ] as Array<[Record<string, unknown> | undefined, EventType]>) {
    if (record) {
      const chat = chatOf(record);
      return { ...base, id: `${updateId ?? "x"}:${type}`, chatId: chat.id, chatType: chat.type, actorId: fromOf(record), type, messageId: idOf(record), reason: "" };
    }
  }

  if (callback) {
    const chat = chatOf(callback.message as Record<string, unknown> | undefined);
    return { ...base, id: `${updateId ?? "x"}:callback`, chatId: chat.id, chatType: chat.type, actorId: fromOf(callback), type: "callback", messageId: idOf(callback.message as Record<string, unknown> | undefined), reason: "" };
  }

  if (member || myMember) {
    const record = (member ?? myMember)!;
    const chat = chatOf(record);
    const actor = record.from as Record<string, unknown> | undefined;
    return {
      ...base,
      id: `${updateId ?? "x"}:member`,
      chatId: chat.id,
      chatType: chat.type,
      actorId: typeof actor?.id === "number" ? actor.id : null,
      type: myMember ? "bot.membership" : "member.status",
      messageId: null,
      reason: "",
    };
  }

  if (joinRequest) {
    const chat = chatOf(joinRequest);
    return { ...base, id: `${updateId ?? "x"}:join_request`, chatId: chat.id, chatType: chat.type, actorId: fromOf(joinRequest), type: "join_request", messageId: null, reason: "" };
  }

  return { ...base, id: `${updateId ?? "x"}:unknown`, chatId: null, chatType: null, actorId: null, type: "system", messageId: null, status: "ignored", reason: "unsupported update type" };
}
