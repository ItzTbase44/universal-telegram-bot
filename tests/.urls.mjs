// src/modules/filters/urls.ts
var TLDS = [
  "com",
  "net",
  "org",
  "io",
  "co",
  "me",
  "ly",
  "gg",
  "xyz",
  "info",
  "site",
  "online",
  "app",
  "dev",
  "ru",
  "ir",
  "bd",
  "sa",
  "in",
  "uk",
  "de",
  "fr",
  "tr",
  "link"
];
var SCHEME_URL = /\bhttps?:\/\/[^\s<>"'`]+/gi;
var WWW_URL = /\bwww\.[^\s<>"'`]+/gi;
var TELEGRAM_URL = /\b(?:t|telegram)\.(?:me|dog)\/[A-Za-z0-9_+\-/]*/gi;
var BARE_DOMAIN = new RegExp(
  `\\b[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\\.(?:${TLDS.join("|")})\\b`,
  "gi"
);
function extractUrls(text) {
  const results = [];
  const seenHosts = /* @__PURE__ */ new Set();
  const push = (raw) => {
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
function domainOf(url) {
  let value = url.trim().toLowerCase();
  value = value.replace(/^[a-z]+:\/\//, "");
  value = value.replace(/^www\./, "");
  const host = value.split(/[/?#]/, 1)[0] ?? "";
  const withoutPort = host.split(":", 1)[0] ?? "";
  const cleaned = withoutPort.replace(/\.+$/, "");
  if (cleaned.length === 0 || !cleaned.includes(".")) return null;
  return cleaned;
}
function domainMatches(host, pattern) {
  const target = pattern.trim().toLowerCase().replace(/^www\./, "").replace(/\.+$/, "");
  if (target.length === 0) return false;
  return host === target || host.endsWith(`.${target}`);
}
var TELEGRAM_INVITE = /^(?:t|telegram)\.(?:me|dog)\/(?:joinchat\/|\+)/;
var TELEGRAM_PUBLIC = /^(?:t|telegram)\.(?:me|dog)\/[A-Za-z0-9_]{3,}$/;
function isTelegramInvite(url) {
  const value = url.replace(/^[a-z]+:\/\//, "").replace(/^www\./, "").toLowerCase();
  return TELEGRAM_INVITE.test(value);
}
function isTelegramLink(url) {
  const value = url.replace(/^[a-z]+:\/\//, "").replace(/^www\./, "").toLowerCase();
  return TELEGRAM_PUBLIC.test(value) || TELEGRAM_INVITE.test(value);
}
var EXTERNAL_INVITE_HOSTS = [
  "discord.gg",
  "discord.com",
  "chat.whatsapp.com",
  "wa.me",
  "join.slack.com",
  "matrix.to",
  "signal.group"
];
function isExternalInvite(url) {
  const host = domainOf(url);
  if (host === null) return false;
  return EXTERNAL_INVITE_HOSTS.some((known) => domainMatches(host, known));
}
export {
  domainMatches,
  domainOf,
  extractUrls,
  isExternalInvite,
  isTelegramInvite,
  isTelegramLink
};
