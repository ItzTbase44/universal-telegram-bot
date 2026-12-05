// Advanced RELAY rule evaluation: keyword modes, link and forwarded-message filters,
// per-rule delivery limits and cross-rule loop detection.
//
// Pure functions only. Nothing here calls Telegram or the database, so every decision can be
// tested and explained before a delivery is attempted.

export type KeywordMode = "contains" | "exact";

export interface RuleView {
  routeId: string;
  sourceChatId: number;
  destChatId: number;
  enabled: boolean;
  keywordsInclude: string[];
  keywordsExclude: string[];
  mediaTypes: string[];
  blockLinks: boolean;
  blockForwarded: boolean;
  deliveryLimit: number;
  captionMode: "keep" | "custom" | "strip";
  captionTemplate: string;
  captionPrefix: string;
  captionSuffix: string;
}

export interface MessageView {
  message_id: number;
  text?: string;
  caption?: string;
  photo?: unknown;
  video?: unknown;
  document?: unknown;
  audio?: unknown;
  voice?: unknown;
  animation?: unknown;
  sticker?: unknown;
  from?: { id?: number };
  forward_origin?: unknown;
  forward_from?: unknown;
  forward_from_chat?: unknown;
  entities?: Array<{ type?: string }>;
  caption_entities?: Array<{ type?: string }>;
}

export interface Decision {
  forward: boolean;
  reason: string;
  caption: string | null;
}

/** Telegram URL entities, plus a plain-text fallback for messages without entities. */
export function hasLink(message: MessageView): boolean {
  const entities = [...(message.entities ?? []), ...(message.caption_entities ?? [])];
  if (entities.some((entity) => entity?.type === "url" || entity?.type === "text_link")) return true;
  const body = `${message.text ?? ""} ${message.caption ?? ""}`;
  return /(?:https?:\/\/|www\.|t\.me\/)/i.test(body);
}

/** True when the message carries any Telegram forward marker. */
export function isForwarded(message: MessageView): boolean {
  return Boolean(message.forward_origin ?? message.forward_from ?? message.forward_from_chat);
}

export function mediaKind(message: MessageView): string {
  if (message.photo) return "photo";
  if (message.video) return "video";
  if (message.document) return "document";
  if (message.audio) return "audio";
  if (message.voice) return "voice";
  if (message.animation) return "animation";
  if (message.sticker) return "sticker";
  return "text";
}

/**
 * Keyword matching. "contains" is a case-insensitive substring test, "exact" compares the whole
 * normalised body so a rule cannot be triggered by an incidental word inside a sentence.
 */
export function matchKeyword(body: string, keyword: string, mode: KeywordMode = "contains"): boolean {
  const needle = keyword.trim().toLowerCase();
  if (needle.length === 0) return false;
  const haystack = body.trim().toLowerCase();
  if (mode === "exact") return haystack === needle;
  return haystack.includes(needle);
}

export function bodyOf(message: MessageView): string {
  return `${message.text ?? ""} ${message.caption ?? ""}`.trim();
}

/** Cross-rule loop risk: a pair of rules pointing at each other will bounce messages forever. */
export function loopRisk(rule: RuleView, others: RuleView[]): string | null {
  if (rule.sourceChatId === rule.destChatId) return "source and destination are the same community";
  const reverse = others.find(
    (other) =>
      other.routeId !== rule.routeId &&
      other.sourceChatId === rule.destChatId &&
      other.destChatId === rule.sourceChatId,
  );
  if (reverse) return `rule ${reverse.routeId} forwards the other way, which would loop`;
  return null;
}

export function deliveryAllowed(delivered: number, limit: number): { allowed: boolean; reason: string } {
  if (limit <= 0) return { allowed: true, reason: "no limit" };
  if (delivered >= limit) return { allowed: false, reason: `delivery limit ${limit} reached` };
  return { allowed: true, reason: "ok" };
}

export function evaluateRule(
  rule: RuleView,
  message: MessageView,
  options: { delivered?: number } = {},
): Decision {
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

/** Stable delivery key: one delivery per route per source message. */
export function deliveryKey(routeId: string, sourceChatId: number, messageId: number): string {
  return `${routeId}:${sourceChatId}:${messageId}`;
}

/**
 * Destination text after wrappers, bounded to Telegram's caption limit. Prefix and suffix are
 * applied only in copy mode; native forward mode cannot rewrite a caption.
 */
export function finalCaption(rule: RuleView, caption: string | null): string | null {
  if (caption === null) return null;
  const wrapped = `${rule.captionPrefix}${caption}${rule.captionSuffix}`;
  const trimmed = wrapped.trim();
  return trimmed.length === 0 ? null : trimmed.slice(0, 1024);
}
