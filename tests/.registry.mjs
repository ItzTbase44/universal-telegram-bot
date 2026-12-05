// src/features/ai.ts
var aiFeature = {
  key: "ai",
  name: "AI assistant",
  phase: 5,
  implemented: false,
  register() {
  }
};

// src/lib/telegram.ts
function isGroupType(type) {
  return type === "group" || type === "supergroup";
}

// src/middleware/owner.ts
function isOwner(deps, userId) {
  return userId !== void 0 && deps.config.ownerIds.includes(userId);
}

// src/lib/exemptions.ts
var TTL_MS = 3e5;
var MAX_ENTRIES = 2e3;
var cache = /* @__PURE__ */ new Map();
function remember(key, staff) {
  cache.set(key, { staff, at: Date.now() });
  while (cache.size > MAX_ENTRIES) {
    const oldest = cache.keys().next().value;
    if (oldest === void 0) break;
    cache.delete(oldest);
  }
}
async function isExempt(ctx, deps, userId) {
  if (isOwner(deps, userId)) return true;
  const chatId = ctx.chat?.id;
  if (chatId === void 0) return null;
  const key = `${chatId}:${userId}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.staff;
  try {
    const member = await ctx.api.getChatMember(chatId, userId);
    const staff = member.status === "administrator" || member.status === "creator";
    remember(key, staff);
    return staff;
  } catch {
    return null;
  }
}

// src/modules/antispam/detectors.ts
var MAX_TRACKED_KEYS = 4e3;
var DetectionState = class {
  activity = /* @__PURE__ */ new Map();
  repeats = /* @__PURE__ */ new Map();
  prune() {
    for (const map of [this.activity, this.repeats]) {
      while (map.size > MAX_TRACKED_KEYS) {
        const oldest = map.keys().next().value;
        if (oldest === void 0) break;
        map.delete(oldest);
      }
    }
  }
  observe(key, at, hash, policy) {
    const floodFrom = at - policy.floodWindowSeconds * 1e3;
    const dupFrom = at - policy.duplicateWindowSeconds * 1e3;
    const times = (this.activity.get(key) ?? []).filter((t) => t > floodFrom);
    times.push(at);
    this.activity.set(key, times);
    const hashes = (this.repeats.get(key) ?? []).filter((entry) => entry.at > dupFrom);
    hashes.push({ hash, at });
    this.repeats.set(key, hashes);
    this.prune();
    return {
      flood: times.length,
      duplicate: hashes.filter((entry) => entry.hash === hash).length
    };
  }
  reset(key) {
    if (key === void 0) {
      this.activity.clear();
      this.repeats.clear();
      return;
    }
    this.activity.delete(key);
    this.repeats.delete(key);
  }
  size() {
    return this.activity.size;
  }
};
function textHash(text) {
  let hash = 2166136261;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 16777619) >>> 0;
  }
  return hash >>> 0;
}
function countEmojis(text) {
  let count = 0;
  for (const _ of text.match(/\p{Extended_Pictographic}/gu) ?? []) count += 1;
  return count;
}
function maxPunctuationRun(text) {
  let best = 0;
  let run2 = 0;
  let previous = "";
  for (const char of text) {
    if (/[!?.,;:~*_\-]/.test(char)) {
      run2 = char === previous ? run2 + 1 : 1;
      previous = char;
      if (run2 > best) best = run2;
    } else {
      run2 = 0;
      previous = "";
    }
  }
  return best;
}
function countMentions(text) {
  return (text.match(/@[A-Za-z0-9_]{3,}/g) ?? []).length;
}
function keyFor(chatId, userId) {
  return `${chatId}:${userId}`;
}
function evaluate(signal, policy, state) {
  const findings = [];
  const text = signal.text ?? "";
  if (text.length > policy.maxChars) {
    findings.push({ rule: "length", score: text.length - policy.maxChars, detail: `${text.length} chars` });
  }
  const emojis = countEmojis(text);
  if (emojis > policy.maxEmojis) {
    findings.push({ rule: "emojis", score: emojis - policy.maxEmojis, detail: `${emojis} emojis` });
  }
  const run2 = maxPunctuationRun(text);
  if (run2 > policy.maxPunctuationRun) {
    findings.push({ rule: "punctuation", score: run2 - policy.maxPunctuationRun, detail: `run of ${run2}` });
  }
  const mentions = Math.max(signal.mentionCount, countMentions(text));
  if (mentions > policy.maxMentions) {
    findings.push({ rule: "mentions", score: mentions - policy.maxMentions, detail: `${mentions} mentions` });
  }
  const windowed = state.observe(keyFor(signal.chatId, signal.userId), signal.at, textHash(text), policy);
  if (windowed.flood > policy.floodMaxMessages) {
    findings.push({
      rule: "flood",
      score: windowed.flood - policy.floodMaxMessages,
      detail: `${windowed.flood} messages in ${policy.floodWindowSeconds}s`
    });
  }
  if (windowed.duplicate > policy.duplicateMaxRepeats) {
    findings.push({
      rule: "duplicate",
      score: windowed.duplicate - policy.duplicateMaxRepeats,
      detail: `${windowed.duplicate} repeats`
    });
  }
  if (signal.joinedAt !== null && signal.at - signal.joinedAt < policy.newMemberGraceSeconds * 1e3) {
    const burst = findings.filter((f) => f.rule === "flood" || f.rule === "duplicate" || f.rule === "mentions");
    if (burst.length > 0) {
      findings.push({ rule: "new_member", score: burst.length, detail: "inside grace window" });
    }
  }
  return findings;
}
function strongest(findings) {
  let best = null;
  for (const finding of findings) {
    if (best === null || finding.score > best.score) best = finding;
  }
  return best;
}

// src/modules/antispam/policy.ts
function policyFromGroup(group) {
  return {
    floodWindowSeconds: group.floodWindowSeconds,
    floodMaxMessages: group.floodMaxMessages,
    duplicateWindowSeconds: group.duplicateWindowSeconds,
    duplicateMaxRepeats: group.duplicateMaxRepeats,
    maxMentions: group.maxMentions,
    maxEmojis: group.maxEmojis,
    maxPunctuationRun: group.maxPunctuationRun,
    maxChars: group.maxChars,
    newMemberGraceSeconds: group.newMemberGraceSeconds
  };
}

// src/modules/antispam/module.ts
var detectionState = new DetectionState();
function registerAntiSpam(bot, deps) {
  bot.on("message", async (ctx, next) => {
    try {
      if (!isGroupType(ctx.chat?.type)) return next();
      const message = ctx.message;
      if (!message || message.from?.is_bot) return next();
      const text = message.text ?? message.caption ?? "";
      if (text.length === 0 || text.startsWith("/")) return next();
      const group = await deps.groups.getGroup(ctx.chat.id, "detect");
      if (!group || group.status !== "active" || group.antispamMode === "off") return next();
      const findings = evaluate(
        {
          chatId: ctx.chat.id,
          userId: message.from.id,
          messageId: message.message_id,
          text,
          mentionCount: 0,
          joinedAt: null,
          at: Date.now()
        },
        policyFromGroup(group),
        detectionState
      );
      if (findings.length === 0) return next();
      const exempt = await isExempt(ctx, deps, message.from.id);
      if (exempt !== false) {
        return next();
      }
      const top = strongest(findings);
      if (!top) return next();
      await deps.spamEvents.record({
        chatId: ctx.chat.id,
        userId: message.from.id,
        updateId: ctx.update.update_id,
        messageId: message.message_id,
        rule: top.rule,
        mode: group.antispamMode,
        action: group.antispamMode === "active" ? "would_act" : "logged",
        score: top.score,
        messageLength: text.length,
        messageHash: hashPrefix(text),
        detail: top.detail,
        rules: findings.map((f) => f.rule)
      });
    } catch (error) {
      deps.log.warn("antispam detection failed", { error: String(error).slice(0, 160) });
    }
    return next();
  });
}
function hashPrefix(text) {
  let hash = 2166136261;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 16777619) >>> 0;
  }
  return hash.toString(16).padStart(8, "0");
}

// src/features/antispam.ts
var antispamFeature = {
  key: "antispam",
  name: "Anti-spam and anti-flood",
  phase: 2,
  implemented: true,
  register: registerAntiSpam
};

// src/features/automation.ts
var automationFeature = {
  key: "automation",
  name: "IF to THEN automation",
  phase: 3,
  implemented: false,
  register() {
  }
};

// src/features/broadcast.ts
var broadcastFeature = {
  key: "broadcast",
  name: "Broadcast management",
  phase: 4,
  implemented: false,
  register() {
  }
};

// src/modules/channels/capability.ts
function postTypeOf(message) {
  if (Array.isArray(message.photo) && message.photo.length > 0) return "photo";
  if (message.video) return "video";
  if (message.document) return "document";
  if (message.audio) return "audio";
  if (message.voice) return "voice";
  if (typeof message.text === "string") return "text";
  return "other";
}
function hasCaption(message) {
  return typeof message.caption === "string" && message.caption.length > 0;
}
function textLengthOf(message) {
  const text = typeof message.text === "string" ? message.text : typeof message.caption === "string" ? message.caption : "";
  return text.length;
}

// src/modules/channels/monitor.ts
async function handle(ctx, deps, kind) {
  try {
    const message = ctx.channelPost ?? ctx.editedChannelPost;
    if (!message) return;
    if (ctx.chat?.type !== "channel") return;
    const channel = await deps.channels.get(ctx.chat.id);
    if (!channel || channel.status !== "active" || !channel.postMonitoring) return;
    if (await deps.channelPosts.alreadyRecorded(ctx.chat.id, message.message_id, kind)) return;
    await deps.channelPosts.record({
      chatId: ctx.chat.id,
      messageId: message.message_id,
      kind,
      postType: postTypeOf(message),
      hasCaption: hasCaption(message),
      textLength: textLengthOf(message)
    });
  } catch (error) {
    deps.log.warn("channel post handling failed", { error: String(error).slice(0, 160) });
  }
}
function registerChannelMonitor(bot, deps) {
  bot.on("channel_post", async (ctx, next) => {
    await handle(ctx, deps, "post");
    return next();
  });
  bot.on("edited_channel_post", async (ctx, next) => {
    await handle(ctx, deps, "edited");
    return next();
  });
}

// src/features/channels.ts
var channelsFeature = {
  key: "channels",
  name: "Channel management",
  phase: 7,
  implemented: true,
  register: registerChannelMonitor
};

// src/lib/journal.ts
function newActionRef(prefix, now = Date.now(), random = Math.random()) {
  const time = now.toString(36).slice(-6);
  const noise = Math.floor(random * 46656).toString(36).padStart(3, "0");
  return `${prefix}${time}${noise}`.slice(0, 16);
}

// src/modules/forwarding/plan.ts
var MAX_ATTEMPTS = 3;
function dedupeKey(routeId, sourceChatId, sourceMessageId) {
  return `${routeId}:${sourceChatId}:${sourceMessageId}`;
}
function classifyFailure(description) {
  const text = (description ?? "").toLowerCase();
  if (text.includes("429") || text.includes("too many requests") || text.includes("retry after")) {
    return "retryable";
  }
  if (text.includes("timeout") || text.includes("timed out") || text.includes("econnreset") || text.includes("network") || text.includes("fetch failed") || text.includes("socket")) {
    return "uncertain";
  }
  if (text.includes("403") || text.includes("forbidden") || text.includes("400") || text.includes("bad request") || text.includes("chat not found") || text.includes("not enough rights") || text.includes("message to copy not found")) {
    return "permanent";
  }
  return "uncertain";
}
function shouldRetry(kind, attemptsUsed) {
  if (attemptsUsed >= MAX_ATTEMPTS) return { retry: false, reason: "attempt limit reached" };
  if (kind === "retryable") return { retry: true, reason: "retryable failure" };
  if (kind === "uncertain") return { retry: false, reason: "outcome uncertain, not retried" };
  return { retry: false, reason: "permanent failure" };
}

// src/modules/forwarding/filters.ts
function mediaTypeOf(message) {
  if (Array.isArray(message.photo) && message.photo.length > 0) return "photo";
  if (message.video) return "video";
  if (message.animation) return "animation";
  if (message.document) return "document";
  if (message.audio) return "audio";
  if (message.voice) return "voice";
  if (typeof message.text === "string") return "text";
  return "other";
}
function bodyOf(message) {
  if (typeof message.text === "string") return message.text;
  if (typeof message.caption === "string") return message.caption;
  return "";
}
function evaluate2(route, message) {
  if (!route.enabled) return { forward: false, reason: "route disabled", caption: null };
  const mediaType = mediaTypeOf(message);
  const allowed = route.mediaTypes.map((value) => value.toLowerCase());
  if (allowed.length > 0 && !allowed.includes(mediaType)) {
    return { forward: false, reason: `media type ${mediaType} not allowed`, caption: null };
  }
  const body = bodyOf(message).toLowerCase();
  for (const keyword of route.keywordsExclude) {
    if (keyword.length > 0 && body.includes(keyword.toLowerCase())) {
      return { forward: false, reason: "excluded keyword", caption: null };
    }
  }
  if (route.keywordsInclude.length > 0) {
    const hit = route.keywordsInclude.some((keyword) => body.includes(keyword.toLowerCase()));
    if (!hit) return { forward: false, reason: "no included keyword", caption: null };
  }
  if (route.captionMode === "strip") return { forward: true, reason: "ok", caption: null };
  if (route.captionMode === "custom") {
    return { forward: true, reason: "ok", caption: route.captionTemplate.length > 0 ? route.captionTemplate : null };
  }
  const original = typeof message.caption === "string" ? message.caption : null;
  return { forward: true, reason: "ok", caption: original };
}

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
function bodyOf2(message) {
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
  const body = bodyOf2(message);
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

// src/modules/forwarding/module.ts
var ROUTE_TTL_MS = 6e4;
var DEST_WINDOW_MS = 6e4;
var DEST_MAX_PER_WINDOW = 20;
var routeCache = /* @__PURE__ */ new Map();
var destWindows = /* @__PURE__ */ new Map();
async function routesFor(chatId, deps) {
  const hit = routeCache.get(chatId);
  const now = Date.now();
  if (hit && now - hit.at < ROUTE_TTL_MS) return hit.routes;
  const routes = await deps.forwardRoutes.forSource(chatId);
  routeCache.set(chatId, { routes, at: now });
  return routes;
}
function destinationAllows(chatId, now = Date.now()) {
  const stamps = (destWindows.get(chatId) ?? []).filter((at) => now - at < DEST_WINDOW_MS);
  if (stamps.length >= DEST_MAX_PER_WINDOW) {
    destWindows.set(chatId, stamps);
    return false;
  }
  stamps.push(now);
  destWindows.set(chatId, stamps);
  return true;
}
async function deliver(ctx, deps, route, message, caption) {
  const sourceChatId = ctx.chat.id;
  const key = dedupeKey(route.routeId, sourceChatId, message.message_id);
  if (await deps.forwardEvents.alreadyHandled(key)) return;
  if (!destinationAllows(route.destChatId)) {
    await deps.forwardEvents.record({
      routeId: route.routeId,
      dedupeKey: key,
      sourceChatId,
      sourceMessageId: message.message_id,
      destChatId: route.destChatId,
      status: "failed",
      attempts: 0,
      telegramMessageId: 0,
      error: "destination rate limited"
    });
    return;
  }
  const options = {};
  if (caption !== null) {
    const wrapped = `${route.captionPrefix ?? ""}${caption}${route.captionSuffix ?? ""}`;
    options.caption = wrapped.slice(0, 1024);
  }
  const send = () => route.deliveryMode === "forward" ? ctx.api.forwardMessage(route.destChatId, sourceChatId, message.message_id) : ctx.api.copyMessage(route.destChatId, sourceChatId, message.message_id, options);
  for (let attempt = 1; attempt <= 2; attempt += 1) {
    const outcome = await deps.journal.run(
      {
        actionRef: newActionRef("f"),
        updateId: Number(ctx.update.update_id ?? 0),
        actorId: Number(message.from?.id ?? 0),
        chatId: route.destChatId,
        engine: "relay",
        actionType: route.deliveryMode === "forward" ? "relay.forward" : "relay.copy",
        args: {
          route: route.routeId,
          source: sourceChatId,
          message: message.message_id,
          attempt,
          media: mediaTypeOf(message)
        },
        risk: "material",
        authStatus: "route_enabled",
        idempotencyKey: key
      },
      send
    );
    if (outcome.ok) {
      await deps.forwardEvents.record({
        routeId: route.routeId,
        dedupeKey: key,
        sourceChatId,
        sourceMessageId: message.message_id,
        destChatId: route.destChatId,
        status: "sent",
        attempts: attempt,
        telegramMessageId: Number(outcome.value?.message_id ?? 0),
        error: ""
      });
      return;
    }
    {
      const description = String(outcome.error ?? "unknown");
      const kind = outcome.state === "UNCERTAIN" ? "uncertain" : classifyFailure(description);
      const retry = shouldRetry(kind, attempt);
      if (!retry.retry) {
        await deps.forwardEvents.record({
          routeId: route.routeId,
          dedupeKey: key,
          sourceChatId,
          sourceMessageId: message.message_id,
          destChatId: route.destChatId,
          status: kind === "uncertain" ? "uncertain" : "failed",
          attempts: attempt,
          telegramMessageId: 0,
          error: description
        });
        deps.log.warn("forward delivery failed", {
          route: route.routeId,
          kind,
          media: mediaTypeOf(message)
        });
        return;
      }
    }
  }
}
async function run(ctx, deps, message) {
  try {
    if (!message || !ctx.chat) return;
    if (typeof message.text === "string" && message.text.startsWith("/")) return;
    const routes = await routesFor(ctx.chat.id, deps);
    if (routes.length === 0) return;
    for (const route of routes) {
      const advanced = evaluateRule(toRuleView(route), message, {
        delivered: route.deliveryLimit > 0 ? (await deps.forwardEvents.count(route.routeId)).value : 0
      });
      const decision = advanced.forward ? advanced : evaluate2(route, message);
      if (!decision.forward) continue;
      await deliver(ctx, deps, route, message, decision.caption);
    }
  } catch (error) {
    deps.log.warn("forwarding failed", { error: String(error).slice(0, 160) });
  }
}
function toRuleView(route) {
  return {
    routeId: route.routeId,
    sourceChatId: route.sourceChatId,
    destChatId: route.destChatId,
    enabled: route.enabled,
    keywordsInclude: route.keywordsInclude,
    keywordsExclude: route.keywordsExclude,
    mediaTypes: route.mediaTypes,
    blockLinks: route.blockLinks,
    blockForwarded: route.blockForwarded,
    deliveryLimit: route.deliveryLimit,
    captionMode: route.captionMode,
    captionTemplate: route.captionTemplate,
    captionPrefix: route.captionPrefix,
    captionSuffix: route.captionSuffix
  };
}
function registerForwarding(bot, deps) {
  bot.on("message", async (ctx, next) => {
    if (ctx.chat && (ctx.chat.type === "group" || ctx.chat.type === "supergroup")) {
      await run(ctx, deps, ctx.message);
    }
    return next();
  });
  bot.on("channel_post", async (ctx, next) => {
    await run(ctx, deps, ctx.channelPost);
    return next();
  });
}

// src/features/forwarding.ts
var forwardingFeature = {
  key: "forwarding",
  name: "Auto forwarding",
  phase: 8,
  implemented: true,
  register: registerForwarding
};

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
var cache2 = /* @__PURE__ */ new Map();
function compileRegex(source, flags = "") {
  const key = `${flags}\0${source}`;
  const hit = cache2.get(key);
  if (hit) return hit;
  const check = validateRegex(source, flags);
  if (!check.ok) return null;
  try {
    const compiled = new RegExp(source, flags);
    if (cache2.size >= MAX_COMPILED) {
      const oldest = cache2.keys().next().value;
      if (oldest !== void 0) cache2.delete(oldest);
    }
    cache2.set(key, compiled);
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

// src/modules/filters/module.ts
function mediaKind2(message) {
  if (message.sticker !== void 0) return "sticker";
  if (message.animation !== void 0) return "animation";
  if (message.document !== void 0) return "document";
  if (message.photo !== void 0) return "photo";
  if (message.video !== void 0) return "video";
  if (message.contact !== void 0) return "contact";
  return "none";
}
function wasForwarded(message) {
  return message.forward_origin !== void 0 || message.forward_from !== void 0 || message.forward_from_chat !== void 0 || message.forward_date !== void 0;
}
function policyFromGroup2(group) {
  return {
    filterMode: group.filterMode,
    linkPolicy: group.linkPolicy,
    blockInvites: group.blockInvites,
    blockContacts: group.blockContacts,
    blockForwards: group.blockForwards,
    maxLinks: group.maxLinks,
    blockStickers: group.blockStickers,
    blockGifs: group.blockGifs,
    blockDocuments: group.blockDocuments,
    blockPhotos: group.blockPhotos,
    blockVideos: group.blockVideos
  };
}
function fingerprint2(text) {
  let hash = 2166136261;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 16777619) >>> 0;
  }
  return hash.toString(16).padStart(8, "0");
}
function registerContentFilter(bot, deps) {
  bot.on("message", async (ctx, next) => {
    try {
      if (!isGroupType(ctx.chat?.type)) return next();
      const message = ctx.message;
      if (!message) return next();
      const from = message.from;
      if (!from || from.is_bot) return next();
      const text = typeof message.text === "string" ? message.text : typeof message.caption === "string" ? message.caption : "";
      const media = mediaKind2(message);
      const hasContactCard = message.contact !== void 0;
      if (text.length === 0 && media === "none" && !hasContactCard) return next();
      const group = await deps.groups.getGroup(ctx.chat.id, "detect");
      if (!group || group.status !== "active" || group.filterMode === "off") return next();
      const rules = await deps.filters.list(ctx.chat.id);
      const findings = dedupeFindings(
        evaluateContent(
          { text, hasForward: wasForwarded(message), media, hasContactCard },
          policyFromGroup2(group),
          rules
        )
      );
      if (findings.length === 0) return next();
      const exempt = await isExempt(ctx, deps, from.id);
      if (exempt !== false) return next();
      for (const finding of findings) {
        await deps.filterEvents.record({
          chatId: ctx.chat.id,
          userId: from.id,
          updateId: ctx.update.update_id,
          messageId: typeof message.message_id === "number" ? message.message_id : 0,
          ruleKind: finding.ruleKind,
          ruleId: finding.ruleId,
          mode: group.filterMode,
          action: group.filterMode === "active" ? "would_act" : "logged",
          score: finding.score,
          messageLength: text.length,
          matchedHash: fingerprint2(`${finding.ruleKind}:${finding.detail}`)
        });
      }
    } catch (error) {
      deps.log.warn("content filter failed", { error: String(error).slice(0, 160) });
    }
    return next();
  });
}

// src/features/filters.ts
var filtersFeature = {
  key: "filters",
  name: "Anti-link and content filter",
  phase: 3,
  implemented: true,
  register: registerContentFilter
};

// src/lib/groups.ts
async function verifyBotPermissions(api, chatId, botId) {
  try {
    const member = await api.getChatMember(chatId, botId);
    const status = String(member.status ?? "unknown");
    if (status !== "administrator" && status !== "creator") {
      return {
        ok: false,
        status,
        canDelete: false,
        canRestrict: false,
        detail: `bot is ${status}, not an administrator`
      };
    }
    const canDelete = member.can_delete_messages === true;
    const canRestrict = member.can_restrict_members === true;
    const missing = [];
    if (!canDelete) missing.push("delete messages");
    if (!canRestrict) missing.push("restrict members");
    return {
      ok: missing.length === 0,
      status,
      canDelete,
      canRestrict,
      detail: missing.length === 0 ? "administrator with required rights" : `missing: ${missing.join(", ")}`
    };
  } catch (error) {
    return {
      ok: false,
      status: "unknown",
      canDelete: false,
      canRestrict: false,
      detail: `permission check failed: ${String(error).slice(0, 120)}`
    };
  }
}

// src/ui/guard.ts
async function denyIfNotOwner(deps, ctx, label) {
  if (isOwner(deps, ctx.from?.id)) return false;
  await ctx.reply("\u{1F512} This command is restricted to the bot owner.").catch(() => void 0);
  void deps.moderationAudit({
    chatId: ctx.chat?.id ?? null,
    actorId: ctx.from?.id ?? null,
    targetId: null,
    action: `denied:${label}`,
    outcome: "denied",
    dryRun: true,
    reason: "not owner"
  });
  return true;
}
function escapeHtml(value) {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

// src/ui/panel.ts
var STARTED_AT = Date.now();
var esc = (value) => value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
var onoff = (value) => value ? "on" : "off";
var BRAND = "IT'z GCM";
function uptime() {
  const seconds = Math.floor((Date.now() - STARTED_AT) / 1e3);
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m`;
  return `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
}
function counts(groups) {
  return {
    total: groups.length,
    active: groups.filter((g) => g.status === "active").length,
    enforced: groups.filter((g) => g.enforcementEnabled).length,
    missingPermissions: groups.filter((g) => !g.permissionsOk).length
  };
}
var backTo = (target, label = "\u25C0\uFE0F Back") => [
  { text: label, callback_data: target }
];
function homeScreen(groups, build, botUsername) {
  const c = counts(groups);
  return {
    text: [
      `\u{1F6E1}\uFE0F <b>${BRAND} \u2014 CONTROL CENTER</b>`,
      "",
      "System status: <b>Online</b>",
      `Bot: @${esc(botUsername)}`,
      `Build: ${build.version} \xB7 phase ${build.phase}`,
      `Uptime: ${uptime()}`,
      "",
      `Registered groups: <b>${c.total}</b>`,
      `Active groups: <b>${c.active}</b>`
    ].join("\n"),
    keyboard: {
      inline_keyboard: [
        [{ text: "\u{1F465} Group Manager", callback_data: "panel:groups" }],
        [
          { text: "\u{1F4CA} System Status", callback_data: "panel:status" },
          { text: "\u{1F4CB} Activity Logs", callback_data: "panel:logs" }
        ],
        [{ text: "\u{1F6E1}\uFE0F Security", callback_data: "panel:security" }],
        [
          { text: "\u2753 Help", callback_data: "panel:help" },
          { text: "\u{1F504} Refresh", callback_data: "panel:refresh" }
        ],
        [{ text: "\u2716\uFE0F Close", callback_data: "nav:close" }]
      ]
    }
  };
}
function groupsScreen(groups) {
  const c = counts(groups);
  return {
    text: [
      "\u{1F465} <b>GROUP MANAGER</b>",
      "",
      `Registered: <b>${c.total}</b>`,
      `Active: <b>${c.active}</b>`,
      `Enforcement enabled: <b>${c.enforced}</b>`,
      "",
      c.total === 0 ? "No groups registered yet. Add the bot to a group as administrator, then send /register there." : "Open a group to see its saved configuration."
    ].join("\n"),
    keyboard: {
      inline_keyboard: [
        [{ text: "\u{1F4CB} Registered Groups", callback_data: "group:list" }],
        [{ text: "\u{1F4DC} Group Rules", callback_data: "group:ruleslist" }],
        backTo("panel:home")
      ]
    }
  };
}
function groupListScreen(groups) {
  const rows = groups.slice(0, 8).map((group) => [
    {
      text: `${group.status === "active" ? "\u{1F7E2}" : "\u26AA\uFE0F"} ${(group.title || String(group.chatId)).slice(0, 26)}`,
      callback_data: `group:view:${group.chatId}`
    }
  ]);
  if (rows.length === 0) rows.push([{ text: "No groups registered", callback_data: "panel:groups" }]);
  rows.push(backTo("panel:groups"));
  return {
    text: ["\u{1F4CB} <b>REGISTERED GROUPS</b>", "", `${groups.length} group(s). Tap one to inspect.`].join("\n"),
    keyboard: { inline_keyboard: rows }
  };
}
function groupViewScreen(group) {
  return {
    text: [
      `\u{1F465} <b>${esc(group.title || "Untitled group")}</b>`,
      `<code>${group.chatId}</code> \xB7 ${esc(group.chatType || "unknown")}`,
      "",
      `Status: <b>${esc(group.status)}</b>`,
      `Dry run: <b>${onoff(group.dryRun)}</b>`,
      `Enforcement: <b>${onoff(group.enforcementEnabled)}</b>`,
      "",
      "<b>Detection</b>",
      `Anti-spam: ${onoff(group.antispamEnabled)}`,
      `Anti-link: ${onoff(group.antilinkEnabled)}`,
      `Welcome: ${onoff(group.welcomeEnabled)}`,
      `Warn limit: ${group.warnLimit}`,
      "",
      `<b>Bot permissions</b>: ${group.permissionsOk ? "ok" : "missing"}`,
      `<i>${esc(group.permissionsDetail || "not checked")}</i>`,
      `Config version: ${group.configVersion}`,
      "",
      "<i>Read-only in this build. No moderation action can run.</i>"
    ].join("\n"),
    keyboard: {
      inline_keyboard: [
        [{ text: "\u{1F4DC} Group Rules", callback_data: `group:rules:${group.chatId}` }],
        backTo("group:list")
      ]
    }
  };
}
function rulesListScreen(groups) {
  const rows = groups.slice(0, 8).map((group) => [
    {
      text: `${group.rulesText ? "\u{1F4DC}" : "\u2796"} ${(group.title || String(group.chatId)).slice(0, 26)}`,
      callback_data: `group:rules:${group.chatId}`
    }
  ]);
  if (rows.length === 0) rows.push([{ text: "No groups registered", callback_data: "panel:groups" }]);
  rows.push(backTo("panel:groups"));
  return {
    text: [
      "\u{1F4DC} <b>GROUP RULES</b>",
      "",
      "\u{1F4DC} rules set \xB7 \u2796 not set",
      "Rules are edited inside the group in a later phase."
    ].join("\n"),
    keyboard: { inline_keyboard: rows }
  };
}
function groupRulesScreen(group) {
  return {
    text: [
      `\u{1F4DC} <b>RULES \u2014 ${esc(group.title || String(group.chatId))}</b>`,
      "",
      group.rulesText ? esc(group.rulesText) : "<i>No rules configured for this group yet.</i>"
    ].join("\n"),
    keyboard: {
      inline_keyboard: [
        [{ text: "\u{1F465} Group Details", callback_data: `group:view:${group.chatId}` }],
        backTo("group:ruleslist")
      ]
    }
  };
}
function statusScreen(groups, build) {
  const c = counts(groups);
  const live = FEATURES.filter((feature) => feature.implemented);
  const pending = FEATURES.filter((feature) => !feature.implemented);
  return {
    text: [
      "\u{1F4CA} <b>SYSTEM STATUS</b>",
      "",
      "Runtime: <b>Online</b>",
      `Build: ${build.version} \xB7 phase ${build.phase}`,
      `Uptime: ${uptime()}`,
      `Groups: ${c.total} registered \xB7 ${c.active} active`,
      "",
      "<b>Live modules</b>",
      ...live.map((feature) => `\u2705 ${esc(feature.name)}`),
      "",
      "<b>Not built yet</b>",
      ...pending.map((feature) => `\u25AB\uFE0F ${esc(feature.name)} (phase ${feature.phase})`)
    ].join("\n"),
    keyboard: { inline_keyboard: [[{ text: "\u{1F504} Refresh", callback_data: "panel:status" }], backTo("panel:home")] }
  };
}
function logsScreen(rows) {
  const body = rows.length === 0 ? ["<i>No audit events recorded yet.</i>"] : rows.map((row) => {
    const when = row.at ? row.at.replace("T", " ").slice(0, 19) : "unknown";
    const mark = row.outcome === "allowed" ? "\u2705" : row.outcome === "denied" ? "\u26D4" : "\u26A0\uFE0F";
    const dry = row.dryRun ? " \xB7 dry" : "";
    return `${mark} <code>${when}</code>
   ${esc(row.action)}${dry} \xB7 ${esc(row.outcome)}`;
  });
  return {
    text: ["\u{1F4CB} <b>ACTIVITY LOGS</b>", "", `Latest ${rows.length} event(s).`, "", ...body].join("\n"),
    keyboard: { inline_keyboard: [[{ text: "\u{1F504} Refresh", callback_data: "panel:logs" }], backTo("panel:home")] }
  };
}
function securityScreen(groups, ownerCount) {
  const c = counts(groups);
  return {
    text: [
      "\u{1F6E1}\uFE0F <b>SECURITY</b>",
      "",
      `Owners configured: <b>${ownerCount}</b>`,
      "Webhook secret: <b>enforced</b>",
      "Owner gate: <b>server-side on every command</b>",
      "Default posture: <b>dry run on, enforcement off</b>",
      "",
      `<b>Groups missing bot permissions</b>: ${c.missingPermissions}`,
      c.missingPermissions > 0 ? "<i>Those groups cannot be moderated until the bot is granted delete messages and restrict members.</i>" : "<i>All registered groups have the required bot permissions.</i>"
    ].join("\n"),
    keyboard: { inline_keyboard: [[{ text: "\u{1F465} Group Manager", callback_data: "panel:groups" }], backTo("panel:home")] }
  };
}
function helpScreen(owner, inGroup) {
  const lines = [
    "\u2753 <b>HELP</b>",
    "",
    "<b>Everyone</b>",
    "/start \xB7 /help \xB7 /id \xB7 /ping"
  ];
  if (inGroup) lines.push("/rules \u2014 this group's rules");
  if (owner) {
    lines.push("", "<b>Owner, private chat</b>", "/panel \xB7 /status \xB7 /groups \xB7 /logs");
    if (inGroup) lines.push("", "<b>Owner, in a group</b>", "/register \xB7 /unregister");
  }
  lines.push("", "<i>No moderation enforcement exists in this build.</i>");
  return {
    text: lines.join("\n"),
    keyboard: { inline_keyboard: [backTo("nav:back")] }
  };
}
function expiredScreen() {
  return {
    text: [
      "\u231B <b>This menu is out of date.</b>",
      "",
      "The control center was updated. Send /panel to open a fresh one."
    ].join("\n")
  };
}

// src/features/groups.ts
async function show(ctx, screen) {
  const options = { parse_mode: "HTML" };
  if (screen.keyboard) options.reply_markup = screen.keyboard;
  try {
    await ctx.editMessageText(screen.text, options);
  } catch {
  }
}
async function home(deps, ctx) {
  const groups = await deps.groups.listGroups();
  return homeScreen(groups, deps.build, ctx.me.username ?? "ItzGCMbot");
}
async function resolveScreen(deps, data, ctx) {
  switch (data) {
    case "panel:home":
    case "panel:refresh":
    case "nav:back":
      return home(deps, ctx);
    case "panel:groups":
      return groupsScreen(await deps.groups.listGroups());
    case "panel:status":
      return statusScreen(await deps.groups.listGroups(), deps.build);
    case "panel:logs":
      return logsScreen(await deps.auditLog.recent(8));
    case "panel:security":
      return securityScreen(await deps.groups.listGroups(), deps.config.ownerIds.length);
    case "panel:help":
      return helpScreen(true, false);
    case "group:list":
      return groupListScreen(await deps.groups.listGroups());
    case "group:ruleslist":
      return rulesListScreen(await deps.groups.listGroups());
    case "nav:close":
      return { text: "Control center closed." };
    default:
      break;
  }
  const view = /^group:view:(-?\d{1,20})$/.exec(data);
  if (view) {
    const group = await deps.groups.getGroup(Number(view[1]), "display");
    return group ? groupViewScreen(group) : expiredScreen();
  }
  const rules = /^group:rules:(-?\d{1,20})$/.exec(data);
  if (rules) {
    const group = await deps.groups.getGroup(Number(rules[1]), "display");
    return group ? groupRulesScreen(group) : expiredScreen();
  }
  return null;
}
var groupsFeature = {
  key: "groups",
  name: "Group management",
  phase: 2,
  implemented: true,
  register(bot, deps) {
    bot.command("register", async (ctx) => {
      if (!isGroupType(ctx.chat?.type)) {
        await ctx.reply("Run /register inside the group you want to register.");
        return;
      }
      if (await denyIfNotOwner(deps, ctx, "/register")) return;
      const chatId = ctx.chat.id;
      const permissions = await verifyBotPermissions(ctx.api, chatId, ctx.me.id);
      let memberCount = null;
      try {
        memberCount = await ctx.api.getChatMemberCount(chatId);
      } catch {
        memberCount = null;
      }
      try {
        const { created, group } = await deps.groups.registerGroup({
          chatId,
          title: ctx.chat.title ?? "",
          chatType: ctx.chat.type,
          actorId: ctx.from.id,
          permissions,
          memberCount
        });
        await deps.moderationAudit({
          chatId,
          actorId: ctx.from.id,
          targetId: null,
          action: created ? "group.register" : "group.reregister",
          outcome: "allowed",
          dryRun: true,
          reason: permissions.detail
        });
        await ctx.reply(
          [
            created ? "<b>Group registered</b>" : "<b>Group updated</b>",
            "",
            `Chat: <code>${chatId}</code>`,
            `Bot permissions: ${permissions.ok ? "ok" : "missing"}`,
            `<i>${escapeHtml(permissions.detail)}</i>`,
            "",
            "Dry run is on and enforcement is off.",
            permissions.ok ? "No moderation action runs in this build." : "Grant delete messages and restrict members before enforcement can ever be enabled."
          ].join("\n"),
          { parse_mode: "HTML" }
        );
      } catch (error) {
        deps.log.error("register failed", { chat_id: chatId, error: String(error).slice(0, 160) });
        await ctx.reply("Registration failed: storage unavailable. Nothing was changed.");
      }
    });
    bot.command("unregister", async (ctx) => {
      if (!isGroupType(ctx.chat?.type)) {
        await ctx.reply("Run /unregister inside the group.");
        return;
      }
      if (await denyIfNotOwner(deps, ctx, "/unregister")) return;
      const chatId = ctx.chat.id;
      try {
        const removed = await deps.groups.unregisterGroup(chatId, ctx.from.id);
        await deps.moderationAudit({
          chatId,
          actorId: ctx.from.id,
          targetId: null,
          action: "group.unregister",
          outcome: removed ? "allowed" : "error",
          dryRun: true,
          reason: removed ? "unregistered" : "not registered"
        });
        await ctx.reply(
          removed ? "Group unregistered. Enforcement and all features are off." : "This group is not registered."
        );
      } catch (error) {
        deps.log.error("unregister failed", { chat_id: chatId, error: String(error).slice(0, 160) });
        await ctx.reply("Unregister failed: storage unavailable. Configuration was not changed.");
      }
    });
    bot.command("panel", async (ctx) => {
      if (await denyIfNotOwner(deps, ctx, "/panel")) return;
      if (ctx.chat?.type !== "private") {
        const username = ctx.me.username ?? "ItzGCMbot";
        await ctx.reply(`Open the control center in a private chat: https://t.me/${username}`);
        return;
      }
      try {
        const screen = await home(deps, ctx);
        await ctx.reply(screen.text, {
          parse_mode: "HTML",
          reply_markup: screen.keyboard
        });
      } catch (error) {
        deps.log.error("panel failed", { error: String(error).slice(0, 160) });
        await ctx.reply("Panel unavailable: storage read failed. No configuration was changed.");
      }
    });
    bot.on("callback_query", async (ctx) => {
      await ctx.answerCallbackQuery().catch(() => void 0);
      if (!isOwner(deps, ctx.from?.id)) {
        await show(ctx, { text: "\u{1F512} This control center is restricted to the bot owner." });
        return;
      }
      try {
        const screen = await resolveScreen(deps, ctx.callbackQuery?.data ?? "", ctx);
        await show(ctx, screen ?? expiredScreen());
      } catch (error) {
        deps.log.error("callback failed", { error: String(error).slice(0, 160) });
        await show(ctx, {
          text: "\u26A0\uFE0F Could not load that screen: storage unavailable. Nothing was changed."
        });
      }
    });
  }
};

// src/features/moderation.ts
var moderationFeature = {
  key: "moderation",
  name: "Moderation and enforcement",
  phase: 4,
  implemented: true,
  register: () => {
  }
};

// src/modules/welcome/template.ts
var TEMPLATE_VARIABLES = [
  "first_name",
  "last_name",
  "username",
  "user_id",
  "chat_title",
  "member_count"
];
var MAX_TEMPLATE_LENGTH = 1e3;
function checkTemplate(template) {
  if (typeof template !== "string") return { ok: false, unknown: [], reason: "template is not text" };
  const trimmed = template.trim();
  if (trimmed.length === 0) return { ok: false, unknown: [], reason: "template is empty" };
  if (template.length > MAX_TEMPLATE_LENGTH) {
    return { ok: false, unknown: [], reason: `template is longer than ${MAX_TEMPLATE_LENGTH} characters` };
  }
  const unknown = [];
  for (const match of template.matchAll(/\{([A-Za-z_][A-Za-z0-9_]*)\}/g)) {
    const name = match[1] ?? "";
    if (!TEMPLATE_VARIABLES.includes(name) && !unknown.includes(name)) {
      unknown.push(name);
    }
  }
  if (unknown.length > 0) {
    return { ok: false, unknown, reason: `unknown variable: ${unknown.join(", ")}` };
  }
  return { ok: true, unknown: [] };
}
function renderTemplate(template, values) {
  const check = checkTemplate(template);
  if (!check.ok) {
    return { ok: false, text: "", error: check.reason, fallback: false };
  }
  const firstName = (values.first_name ?? "").trim() || "there";
  const username = (values.username ?? "").trim();
  const fallback = username.length === 0;
  const resolved = {
    first_name: firstName,
    last_name: (values.last_name ?? "").trim(),
    username: fallback ? firstName : username,
    user_id: (values.user_id ?? "").trim(),
    chat_title: (values.chat_title ?? "").trim() || "this group",
    member_count: (values.member_count ?? "").trim()
  };
  let text = escapeHtml(template).replace(/\{([A-Za-z_][A-Za-z0-9_]*)\}/g, (whole, name) => {
    if (!TEMPLATE_VARIABLES.includes(name)) return whole;
    return escapeHtml(resolved[name]);
  });
  text = text.replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
  if (text.length === 0) {
    return { ok: false, text: "", error: "template rendered to nothing", fallback };
  }
  return { ok: true, text, fallback };
}

// src/modules/welcome/module.ts
function templateFor(group, kind) {
  return kind === "welcome" ? group.welcomeText : group.goodbyeText;
}
function enabledFor(group, kind) {
  return kind === "welcome" ? group.welcomeEnabled : group.goodbyeEnabled;
}
async function buildValues(ctx, deps, member, template) {
  const values = {
    first_name: member.first_name ?? "",
    last_name: member.last_name ?? "",
    username: member.username ?? "",
    user_id: String(member.id),
    chat_title: ctx.chat && "title" in ctx.chat ? String(ctx.chat.title ?? "") : "",
    member_count: ""
  };
  if (template.includes("{member_count}")) {
    try {
      const count = await ctx.api.getChatMemberCount(ctx.chat.id);
      values.member_count = String(count);
    } catch {
      deps.log.warn("member count unavailable", { chat_id: ctx.chat?.id });
    }
  }
  return values;
}
async function deliver2(ctx, deps, kind, member) {
  const chatId = ctx.chat.id;
  const group = await deps.groups.getGroup(chatId, "detect");
  if (!group || group.status !== "active") return;
  if (!enabledFor(group, kind)) {
    await deps.welcomeEvents.record({
      chatId,
      userId: member.id,
      kind,
      status: "skipped",
      messageId: 0,
      error: "disabled"
    });
    return;
  }
  const template = templateFor(group, kind);
  const values = await buildValues(ctx, deps, member, template);
  const rendered = renderTemplate(template, values);
  if (!rendered.ok) {
    await deps.welcomeEvents.record({
      chatId,
      userId: member.id,
      kind,
      status: "failed",
      messageId: 0,
      error: rendered.error ?? "render failed"
    });
    deps.log.warn("welcome template rejected", { chat_id: chatId, kind, error: rendered.error });
    return;
  }
  const useButton = kind === "welcome" && group.welcomeRulesButton && group.rulesText.length > 0;
  const options = { parse_mode: "HTML" };
  if (useButton) {
    options.reply_markup = {
      inline_keyboard: [[{ text: "\u{1F4DC} Rules", callback_data: `w:rules:${chatId}` }]]
    };
  }
  try {
    const sent = await ctx.reply(rendered.text, options);
    await deps.welcomeEvents.record({
      chatId,
      userId: member.id,
      kind,
      status: "sent",
      messageId: sent.message_id,
      error: ""
    });
  } catch (error) {
    await deps.welcomeEvents.record({
      chatId,
      userId: member.id,
      kind,
      status: "failed",
      messageId: 0,
      error: String(error).slice(0, 120)
    });
    deps.log.warn("welcome delivery failed", { chat_id: chatId, kind });
  }
}
function registerWelcome(bot, deps) {
  bot.on("message:new_chat_members", async (ctx, next) => {
    try {
      if (!isGroupType(ctx.chat?.type)) return next();
      const joined = ctx.message?.new_chat_members ?? [];
      for (const member of joined) {
        if (member.is_bot) {
          await deps.welcomeEvents.record({
            chatId: ctx.chat.id,
            userId: member.id,
            kind: "welcome",
            status: "skipped",
            messageId: 0,
            error: "member is a bot"
          });
          continue;
        }
        await deliver2(ctx, deps, "welcome", member);
      }
      const group = await deps.groups.getGroup(ctx.chat.id, "detect");
      if (group?.welcomeEnabled && group.welcomeCleanup && ctx.message) {
        try {
          await ctx.api.deleteMessage(ctx.chat.id, ctx.message.message_id);
        } catch {
          deps.log.warn("welcome cleanup skipped", { chat_id: ctx.chat.id });
        }
      }
    } catch (error) {
      deps.log.warn("welcome hook failed", { error: String(error).slice(0, 160) });
    }
    return next();
  });
  bot.on("message:left_chat_member", async (ctx, next) => {
    try {
      if (!isGroupType(ctx.chat?.type)) return next();
      const member = ctx.message?.left_chat_member;
      if (!member) return next();
      if (member.is_bot) return next();
      await deliver2(ctx, deps, "goodbye", member);
    } catch (error) {
      deps.log.warn("goodbye hook failed", { error: String(error).slice(0, 160) });
    }
    return next();
  });
}

// src/features/welcome.ts
var welcomeFeature = {
  key: "welcome",
  name: "Welcome, goodbye and rules",
  phase: 5,
  implemented: true,
  register: registerWelcome
};

// src/features/groupmanager.ts
var groupManagerFeature = {
  key: "groupmanager",
  name: "Advanced group manager",
  phase: 6,
  implemented: true,
  register: () => {
  }
};

// src/features/health.ts
var healthFeature = {
  key: "health",
  name: "Health monitoring",
  phase: 5,
  implemented: false,
  register() {
  }
};

// src/features/scheduled.ts
var scheduledFeature = {
  key: "scheduled",
  name: "Scheduled messages",
  phase: 4,
  implemented: false,
  register() {
  }
};

// src/features/security.ts
var securityFeature = {
  key: "security",
  name: "Security and audit",
  phase: 2,
  implemented: false,
  register() {
  }
};

// src/features/status.ts
var STATUS_ORDER = [
  "PRODUCTION_ENABLED",
  "LIVE_VERIFIED",
  "INTEGRATION_TESTED",
  "UNIT_TESTED",
  "IMPLEMENTED",
  "BLOCKED",
  "NOT_IMPLEMENTED"
];
var FEATURE_STATUS = {
  groups: { status: "LIVE_VERIFIED", note: "adda group registered, panel and doctor exercised live" },
  antispam: { status: "LIVE_VERIFIED", note: "detection logs live in dry mode; enforcement not enabled" },
  filters: { status: "LIVE_VERIFIED", note: "filter engine and rules exercised on the test group" },
  moderation: { status: "UNIT_TESTED", note: "executor journaled; no consenting subject to moderate live" },
  welcome: { status: "LIVE_VERIFIED", note: "welcome settings changed and snapshotted live" },
  groupmanager: { status: "LIVE_VERIFIED", note: "settings, language and DNA history exercised live" },
  channels: { status: "LIVE_VERIFIED", note: "Itz Adda registered, permissions read live" },
  forwarding: { status: "INTEGRATION_TESTED", note: "copy path journaled; no route configured live" },
  automation: { status: "NOT_IMPLEMENTED", note: "rules engine not built" },
  scheduled: { status: "NOT_IMPLEMENTED", note: "durable scheduler not built" },
  broadcast: { status: "NOT_IMPLEMENTED", note: "stub only; must not be activated" },
  ai: { status: "NOT_IMPLEMENTED", note: "NEXUS AI not built" },
  security: { status: "INTEGRATION_TESTED", note: "journal, owner console, GUARD events, GATE join requests; enforcement and captcha restrictions off" },
  health: { status: "LIVE_VERIFIED", note: "health and reliability views answered live" }
};
function statusFor(key) {
  return FEATURE_STATUS[key] ?? { status: "NOT_IMPLEMENTED", note: "no status recorded" };
}
function countByStatus(keys) {
  const counts2 = Object.fromEntries(STATUS_ORDER.map((s) => [s, 0]));
  for (const key of keys) counts2[statusFor(key).status] += 1;
  return counts2;
}

// src/features/registry.ts
var FEATURES = [
  groupsFeature,
  antispamFeature,
  filtersFeature,
  moderationFeature,
  welcomeFeature,
  groupManagerFeature,
  channelsFeature,
  forwardingFeature,
  automationFeature,
  scheduledFeature,
  broadcastFeature,
  aiFeature,
  securityFeature,
  healthFeature
];
export {
  FEATURES,
  FEATURE_STATUS,
  STATUS_ORDER,
  countByStatus,
  statusFor
};
