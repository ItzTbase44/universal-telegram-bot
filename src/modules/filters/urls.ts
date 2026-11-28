// URL extraction and domain matching. Entirely offline.
//
// No message ever causes an HTTP request. A link is judged only by its own text:
// scheme, host and path. That means a redirector or a URL shortener cannot be resolved
// here, which is a deliberate limitation rather than an oversight.

/** Curated TLDs for detecting bare domains such as "example.com" with no scheme. */
const TLDS = [
  "com", "net", "org", "io", "co", "me", "ly", "gg", "xyz", "info", "site",
  "online", "app", "dev", "ru", "ir", "bd", "sa", "in", "uk", "de", "fr", "tr", "link",
];

const SCHEME_URL = /\bhttps?:\/\/[^\s<>"'`]+/gi;
const WWW_URL = /\bwww\.[^\s<>"'`]+/gi;
const TELEGRAM_URL = /\b(?:t|telegram)\.(?:me|dog)\/[A-Za-z0-9_+\-/]*/gi;
const BARE_DOMAIN = new RegExp(
  `\\b[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\\.(?:${TLDS.join("|")})\\b`,
  "gi",
);

/**
 * Every distinct link in a message, lowercased and de-duplicated by host.
 *
 * A full URL and its bare domain are the same link: "https://example.com" must not also
 * be reported as "example.com". Full URLs are collected first so their hosts can
 * suppress the bare-domain pass.
 */
export function extractUrls(text: string): string[] {
  const results: string[] = [];
  const seenHosts = new Set<string>();

  const push = (raw: string): void => {
    const cleaned = raw.replace(/[.,;:!?)\]]+$/, "").toLowerCase();
    if (cleaned.length === 0) return;
    if (!results.includes(cleaned)) results.push(cleaned);
    const host = domainOf(cleaned);
    if (host !== null) seenHosts.add(host);
  };

  for (const pattern of [SCHEME_URL, WWW_URL, TELEGRAM_URL]) {
    for (const match of text.match(pattern) ?? []) push(match);
  }
  for (const match of text.match(BARE_DOMAIN) ?? []) {
    const host = domainOf(match.replace(/[.,;:!?)\]]+$/, "").toLowerCase());
    if (host !== null && seenHosts.has(host)) continue;
    push(match);
  }
  return results;
}

/** Hostname only, lowercased, without www., port or trailing dot. */
export function domainOf(url: string): string | null {
  let value = url.trim().toLowerCase();
  value = value.replace(/^[a-z]+:\/\//, "");
  value = value.replace(/^www\./, "");
  const host = value.split(/[/?#]/, 1)[0] ?? "";
  const withoutPort = host.split(":", 1)[0] ?? "";
  const cleaned = withoutPort.replace(/\.+$/, "");
  if (cleaned.length === 0 || !cleaned.includes(".")) return null;
  return cleaned;
}

/**
 * True when host equals the pattern or is a subdomain of it.
 * "a.example.com" matches "example.com"; "notexample.com" does not.
 */
export function domainMatches(host: string, pattern: string): boolean {
  const target = pattern.trim().toLowerCase().replace(/^www\./, "").replace(/\.+$/, "");
  if (target.length === 0) return false;
  return host === target || host.endsWith(`.${target}`);
}

const TELEGRAM_INVITE = /^(?:t|telegram)\.(?:me|dog)\/(?:joinchat\/|\+)/;
const TELEGRAM_PUBLIC = /^(?:t|telegram)\.(?:me|dog)\/[A-Za-z0-9_]{3,}$/;

/** Private Telegram invite links, which add a member to a chat directly. */
export function isTelegramInvite(url: string): boolean {
  const value = url.replace(/^[a-z]+:\/\//, "").replace(/^www\./, "").toLowerCase();
  return TELEGRAM_INVITE.test(value);
}

/** A public t.me username link. Still a Telegram link, but not an invite. */
export function isTelegramLink(url: string): boolean {
  const value = url.replace(/^[a-z]+:\/\//, "").replace(/^www\./, "").toLowerCase();
  return TELEGRAM_PUBLIC.test(value) || TELEGRAM_INVITE.test(value);
}

const EXTERNAL_INVITE_HOSTS = [
  "discord.gg", "discord.com", "chat.whatsapp.com", "wa.me",
  "join.slack.com", "matrix.to", "signal.group",
];

/** Invite links for other platforms. */
export function isExternalInvite(url: string): boolean {
  const host = domainOf(url);
  if (host === null) return false;
  return EXTERNAL_INVITE_HOSTS.some((known) => domainMatches(host, known));
}
