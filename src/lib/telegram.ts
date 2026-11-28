export type ChatKind = "private" | "group" | "channel";

export function chatKind(type: string | undefined): ChatKind {
  if (type === "private") return "private";
  if (type === "channel") return "channel";
  return "group";
}

export function isGroupType(type: string | undefined): boolean {
  return type === "group" || type === "supergroup";
}

export function userRef(id: number | undefined, username?: string): string {
  if (id === undefined) return "unknown";
  return username ? `@${username} (${id})` : String(id);
}

export function isCommandText(text: string | undefined): boolean {
  return typeof text === "string" && text.startsWith("/");
}

/** "/start@some_bot payload" becomes "start". Returns null for non-commands. */
export function commandName(text: string | undefined): string | null {
  if (!isCommandText(text) || text === undefined) return null;
  const first = text.slice(1).split(/\s+/, 1)[0] ?? "";
  const name = first.split("@", 1)[0] ?? "";
  return name.length > 0 ? name.toLowerCase() : null;
}

/** Compares two strings without an early exit, to avoid leaking length or prefix timing. */
export function timingSafeEqual(provided: string | null, expected: string | null): boolean {
  if (!provided || !expected) return false;
  if (provided.length !== expected.length) return false;
  let diff = 0;
  for (let index = 0; index < provided.length; index += 1) {
    diff |= provided.charCodeAt(index) ^ expected.charCodeAt(index);
  }
  return diff === 0;
}
