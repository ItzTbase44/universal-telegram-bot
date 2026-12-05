// src/lib/relay-rules.ts
function hasLink(message) {
  const entities = [...message.entities ?? [], ...message.caption_entities ?? []];
  if (entities.some((entity) => entity?.type === "url" || entity?.type === "text_link")) return true;
  const body = `${message.text ?? ""} ${message.caption ?? ""}`;
  return /(?:https?:\/\/|www\.|t\.me\/)/i.test(body);
}
function isForwarded(message) {
  return Boolean(message.forward_origin ?? message.forward_from ?? message.forward_from_chat);
}
function mediaKind(message) {
  if (message.photo) return "photo";
  if (message.video) return "video";
  if (message.document) return "document";
  if (message.audio) return "audio";
  if (message.voice) return "voice";
  if (message.animation) return "animation";
  if (message.sticker) return "sticker";
  return "text";
}
function matchKeyword(body, keyword, mode = "contains") {
  const needle = keyword.trim().toLowerCase();
  if (needle.length === 0) return false;
  const haystack = body.trim().toLowerCase();
  if (mode === "exact") return haystack === needle;
  return haystack.includes(needle);
}
function bodyOf(message) {
  return `${message.text ?? ""} ${message.caption ?? ""}`.trim();
}
function loopRisk(rule, others) {
  if (rule.sourceChatId === rule.destChatId) return "source and destination are the same community";
  const reverse = others.find(
    (other) => other.routeId !== rule.routeId && other.sourceChatId === rule.destChatId && other.destChatId === rule.sourceChatId
  );
  if (reverse) return `rule ${reverse.routeId} forwards the other way, which would loop`;
  return null;
}
function deliveryAllowed(delivered, limit) {
  if (limit <= 0) return { allowed: true, reason: "no limit" };
  if (delivered >= limit) return { allowed: false, reason: `delivery limit ${limit} reached` };
  return { allowed: true, reason: "ok" };
}
function evaluateRule(rule, message, options = {}) {
  if (!rule.enabled) return { forward: false, reason: "rule paused", caption: null };
  const loop = loopRisk(rule, []);
  if (loop) return { forward: false, reason: loop, caption: null };
  const limit = deliveryAllowed(options.delivered ?? 0, rule.deliveryLimit);
  if (!limit.allowed) return { forward: false, reason: limit.reason, caption: null };
  const kind = mediaKind(message);
  const allowed = rule.mediaTypes.map((value) => value.toLowerCase());
  if (allowed.length > 0 && !allowed.includes(kind)) {
    return { forward: false, reason: `media type ${kind} not allowed`, caption: null };
  }
  if (rule.blockLinks && hasLink(message)) return { forward: false, reason: "links blocked", caption: null };
  if (rule.blockForwarded && isForwarded(message)) {
    return { forward: false, reason: "forwarded messages blocked", caption: null };
  }
  const body = bodyOf(message);
  for (const keyword of rule.keywordsExclude) {
    if (matchKeyword(body, keyword)) return { forward: false, reason: `excluded keyword ${keyword}`, caption: null };
  }
  if (rule.keywordsInclude.length > 0) {
    const hit = rule.keywordsInclude.some((keyword) => matchKeyword(body, keyword));
    if (!hit) return { forward: false, reason: "no included keyword", caption: null };
  }
  if (rule.captionMode === "strip") return { forward: true, reason: "ok", caption: null };
  if (rule.captionMode === "custom") {
    return { forward: true, reason: "ok", caption: rule.captionTemplate.length > 0 ? rule.captionTemplate : null };
  }
  const original = typeof message.caption === "string" ? message.caption : null;
  return { forward: true, reason: "ok", caption: original };
}
function deliveryKey(routeId, sourceChatId, messageId) {
  return `${routeId}:${sourceChatId}:${messageId}`;
}
function finalCaption(rule, caption) {
  if (caption === null) return null;
  const wrapped = `${rule.captionPrefix}${caption}${rule.captionSuffix}`;
  const trimmed = wrapped.trim();
  return trimmed.length === 0 ? null : trimmed.slice(0, 1024);
}
export {
  bodyOf,
  deliveryAllowed,
  deliveryKey,
  evaluateRule,
  finalCaption,
  hasLink,
  isForwarded,
  loopRisk,
  matchKeyword,
  mediaKind
};
