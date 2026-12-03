// src/lib/channelref.ts
var USERNAME = /^@([A-Za-z][A-Za-z0-9_]{3,31})$/;
function parseChannelRef(input) {
  const raw = (input ?? "").trim();
  if (raw.length === 0) return { ok: false, reason: "no channel given" };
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
  if (!raw.startsWith("-100")) {
    return { ok: false, reason: "channel ids begin with -100" };
  }
  return { ok: true, kind: "id", chatId, username: null };
}
function isChannelType(value) {
  return String(value ?? "") === "channel";
}
export {
  isChannelType,
  parseChannelRef
};
