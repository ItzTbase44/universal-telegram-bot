// Parsing a channel reference typed by a human.
//
// A numeric id and a @username are the only accepted forms. This decides syntax only:
// whether the target really is a channel, and whether the bot administers it, is decided
// by Telegram on every call, never by the shape of the input.

export interface ChannelRef {
  ok: true;
  kind: "id" | "username";
  chatId: number | null;
  username: string | null;
}

export interface ChannelRefError {
  ok: false;
  reason: string;
}

export type ParsedChannelRef = ChannelRef | ChannelRefError;

const USERNAME = /^@([A-Za-z][A-Za-z0-9_]{3,31})$/;

export function parseChannelRef(input: string): ParsedChannelRef {
  const raw = (input ?? "").trim();
  if (raw.length === 0) return { ok: false, reason: "no channel given" };

  // t.me/name and https://t.me/name are accepted as a convenience.
  const link = /^(?:https?:\/\/)?t\.me\/([A-Za-z][A-Za-z0-9_]{3,31})\/?$/i.exec(raw);
  if (link) {
    return { ok: true, kind: "username", chatId: null, username: `@${link[1]}` };
  }

  const at = USERNAME.exec(raw);
  if (at) {
    return { ok: true, kind: "username", chatId: null, username: `@${at[1]}` };
  }

  if (!/^-\d+$/.test(raw)) {
    return { ok: false, reason: "use a numeric channel id or an @username" };
  }
  const chatId = Number(raw);
  if (!Number.isSafeInteger(chatId)) {
    return { ok: false, reason: "that id is not a valid integer" };
  }
  // Channels and supergroups are the only chats whose ids begin with -100.
  if (!raw.startsWith("-100")) {
    return { ok: false, reason: "channel ids begin with -100" };
  }
  return { ok: true, kind: "id", chatId, username: null };
}

/** True when a resolved chat really is a channel. */
export function isChannelType(value: unknown): boolean {
  return String(value ?? "") === "channel";
}
