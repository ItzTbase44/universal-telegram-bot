// src/modules/filters/text.ts
function normalize(text) {
  return text.toLowerCase().replace(/[\u200B-\u200D\uFEFF]/g, "").replace(/\s+/g, " ").trim();
}
function containsKeyword(text, keyword) {
  const haystack = normalize(text);
  const needle = normalize(keyword);
  if (needle.length === 0) return false;
  if (/^[a-z0-9 _-]+$/.test(needle)) {
    const escaped = needle.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    return new RegExp(`(?:^|[^a-z0-9])${escaped}(?:$|[^a-z0-9])`).test(haystack);
  }
  return haystack.includes(needle);
}
var EMAIL = /[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/i;
var PHONE = /(?:\+?\d[\d\s().-]{6,18}\d)/;
function fingerprint(value) {
  let hash = 2166136261;
  for (let i = 0; i < value.length; i += 1) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 16777619) >>> 0;
  }
  return hash.toString(16).padStart(8, "0");
}
function detectContact(text) {
  const hits = [];
  const email = EMAIL.exec(text);
  if (email) hits.push({ kind: "email", hash: fingerprint(email[0]) });
  const compact = text.replace(/[\s().-]/g, "");
  const phone = PHONE.exec(compact) ?? PHONE.exec(text);
  if (phone) {
    const digits = phone[0].replace(/\D/g, "");
    if (digits.length >= 7 && digits.length <= 15) {
      hits.push({ kind: "phone", hash: fingerprint(digits) });
    }
  }
  return hits;
}

// src/modules/filters/safe-regex.ts
var MAX_PATTERN_LENGTH = 200;
var MAX_INPUT_LENGTH = 1e3;
var MAX_COMPILED = 200;
var ALLOWED_FLAGS = "imsu";
function validateRegex(source, flags = "") {
  if (typeof source !== "string" || source.trim().length === 0) {
    return { ok: false, reason: "pattern is empty" };
  }
  if (source.length > MAX_PATTERN_LENGTH) {
    return { ok: false, reason: `pattern longer than ${MAX_PATTERN_LENGTH} characters` };
  }
  for (const flag of flags) {
    if (!ALLOWED_FLAGS.includes(flag)) return { ok: false, reason: `flag "${flag}" is not allowed` };
  }
  if (/\\[1-9]/.test(source)) {
    return { ok: false, reason: "backreferences are not allowed" };
  }
  if (/\(\?<[=!]/.test(source)) {
    return { ok: false, reason: "lookbehind is not allowed" };
  }
  if (/\((?:\?:)?[^()]*[+*]\)[+*]/.test(source) || /\((?:\?:)?[^()]*\{[^}]*\}\)[+*{]/.test(source)) {
    return { ok: false, reason: "nested quantifier can backtrack catastrophically" };
  }
  if (/\([^()]*\|[^()]*\)[+*]/.test(source)) {
    return { ok: false, reason: "quantified alternation is not allowed" };
  }
  const unbounded = (source.match(/[+*]/g) ?? []).length;
  if (unbounded > 6) {
    return { ok: false, reason: "too many unbounded quantifiers" };
  }
  try {
    new RegExp(source, flags);
  } catch (error) {
    return { ok: false, reason: `invalid pattern: ${String(error).slice(0, 80)}` };
  }
  return { ok: true };
}
var cache = /* @__PURE__ */ new Map();
function compileRegex(source, flags = "") {
  const key = `${flags}\0${source}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const check = validateRegex(source, flags);
  if (!check.ok) return null;
  try {
    const compiled = new RegExp(source, flags);
    if (cache.size >= MAX_COMPILED) {
      const oldest = cache.keys().next().value;
      if (oldest !== void 0) cache.delete(oldest);
    }
    cache.set(key, compiled);
    return compiled;
  } catch {
    return null;
  }
}
function safeTest(regex, input) {
  const bounded = input.length > MAX_INPUT_LENGTH ? input.slice(0, MAX_INPUT_LENGTH) : input;
  try {
    regex.lastIndex = 0;
    return regex.test(bounded);
  } catch {
    return false;
  }
}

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
function isTelegramInvite(url) {
  const value = url.replace(/^[a-z]+:\/\//, "").replace(/^www\./, "").toLowerCase();
  return TELEGRAM_INVITE.test(value);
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

// src/modules/filters/engine.ts
function enabled(rules, kind) {
  return rules.filter((rule) => rule.enabled && rule.kind === kind);
}
function evaluateContent(signal, policy, rules) {
  if (policy.filterMode === "off") return [];
  const findings = [];
  const text = signal.text ?? "";
  const allowKeywords = enabled(rules, "keyword_allow");
  const exemptByKeyword = allowKeywords.some((rule) => containsKeyword(text, rule.pattern));
  const urls = extractUrls(text);
  const deniedDomains = enabled(rules, "domain_deny");
  const allowedDomains = enabled(rules, "domain_allow");
  for (const url of urls) {
    if (policy.blockInvites && (isTelegramInvite(url) || isExternalInvite(url))) {
      findings.push({ ruleKind: "invite", ruleId: null, score: 2, detail: "invite link" });
      continue;
    }
    const host = domainOf(url);
    if (host === null) {
      if (policy.linkPolicy === "deny") {
        findings.push({ ruleKind: "link", ruleId: null, score: 1, detail: "link" });
      }
      continue;
    }
    const denied = deniedDomains.find((rule) => domainMatches(host, rule.pattern));
    if (denied) {
      findings.push({ ruleKind: "domain_deny", ruleId: denied.id, score: 3, detail: "denied domain" });
      continue;
    }
    if (policy.linkPolicy === "deny") {
      findings.push({ ruleKind: "link", ruleId: null, score: 1, detail: "link" });
      continue;
    }
    if (policy.linkPolicy === "allowlist") {
      const allowed = allowedDomains.some((rule) => domainMatches(host, rule.pattern));
      if (!allowed) {
        findings.push({ ruleKind: "domain_not_allowed", ruleId: null, score: 2, detail: "domain not allowlisted" });
      }
    }
  }
  if (urls.length > policy.maxLinks) {
    findings.push({ ruleKind: "max_links", ruleId: null, score: urls.length - policy.maxLinks, detail: `${urls.length} links` });
  }
  if (!exemptByKeyword) {
    for (const rule of enabled(rules, "keyword_deny")) {
      if (containsKeyword(text, rule.pattern)) {
        findings.push({ ruleKind: "keyword_deny", ruleId: rule.id, score: 2, detail: "blocked keyword" });
        break;
      }
    }
    for (const rule of enabled(rules, "regex")) {
      const compiled = compileRegex(rule.pattern, rule.flags);
      if (compiled && safeTest(compiled, text)) {
        findings.push({ ruleKind: "regex", ruleId: rule.id, score: 2, detail: "regex matched" });
        break;
      }
    }
  }
  if (policy.blockContacts) {
    const contacts = detectContact(text);
    if (signal.hasContactCard || contacts.length > 0) {
      findings.push({ ruleKind: "contact", ruleId: null, score: 2, detail: "contact information" });
    }
  }
  if (policy.blockForwards && signal.hasForward) {
    findings.push({ ruleKind: "forward", ruleId: null, score: 1, detail: "forwarded content" });
  }
  const mediaBlocked = signal.media === "sticker" && policy.blockStickers || signal.media === "animation" && policy.blockGifs || signal.media === "document" && policy.blockDocuments || signal.media === "photo" && policy.blockPhotos || signal.media === "video" && policy.blockVideos;
  if (mediaBlocked) {
    findings.push({ ruleKind: "media", ruleId: null, score: 1, detail: signal.media });
  }
  return findings;
}
function dedupeFindings(findings) {
  const seen = /* @__PURE__ */ new Map();
  for (const finding of findings) {
    const existing = seen.get(finding.ruleKind);
    if (!existing || finding.score > existing.score) seen.set(finding.ruleKind, finding);
  }
  return [...seen.values()];
}
export {
  dedupeFindings,
  evaluateContent
};
