// src/lib/groups.ts
var DISPLAY_TTL_MS = 6e4;
var ENFORCE_TTL_MS = 15e3;
var DETECT_TTL_MS = 3e5;
var MAX_CACHE_ENTRIES = 200;
function parseLanguage(value) {
  const raw = String(value ?? "").trim().toLowerCase();
  return raw === "bn" || raw === "ar" ? raw : "en";
}
function num(value, fallback) {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}
function parseMode(value) {
  const raw = String(value ?? "").trim().toLowerCase();
  return raw === "dry" || raw === "active" ? raw : "off";
}
function parseFilterMode(value) {
  const raw = String(value ?? "").trim().toLowerCase();
  if (raw === "off" || raw === "active") return raw;
  return "dry";
}
function parseLinkPolicy(value) {
  const raw = String(value ?? "").trim().toLowerCase();
  return raw === "deny" || raw === "allowlist" ? raw : "allow";
}
function parseModerationMode(value) {
  const raw = String(value ?? "").trim().toLowerCase();
  return raw === "dry" || raw === "active" ? raw : "off";
}
function parseWarnAction(value) {
  const raw = String(value ?? "").trim().toLowerCase();
  return raw === "mute" || raw === "kick" || raw === "ban" ? raw : "none";
}
var DEFAULT_WARN_EXPIRY_DAYS = 30;
var DEFAULT_WARN_LIMIT = 3;
var cache = /* @__PURE__ */ new Map();
var inFlight = /* @__PURE__ */ new Map();
function clearGroupCache() {
  cache.clear();
  inFlight.clear();
}
function cacheSet(chatId, group, now) {
  cache.delete(chatId);
  cache.set(chatId, { group, fetchedAt: now });
  while (cache.size > MAX_CACHE_ENTRIES) {
    const oldest = cache.keys().next().value;
    if (oldest === void 0) break;
    cache.delete(oldest);
  }
}
function invalidateGroupCache(chatId) {
  if (chatId === void 0) cache.clear();
  else cache.delete(chatId);
}
function cacheSize() {
  return cache.size;
}
function toGroupConfig(record) {
  return {
    id: String(record.id ?? ""),
    chatId: Number(record.chat_id ?? 0),
    title: String(record.title ?? ""),
    chatType: String(record.chat_type ?? ""),
    status: String(record.status ?? "unregistered"),
    // Defaults are deliberately restrictive: unconfigured means dry run, no enforcement.
    dryRun: record.dry_run !== false,
    enforcementEnabled: record.enforcement_enabled === true,
    antispamEnabled: record.antispam_enabled === true,
    antispamMode: parseMode(record.antispam_mode),
    floodWindowSeconds: num(record.flood_window_seconds, 10),
    floodMaxMessages: num(record.flood_max_messages, 8),
    duplicateWindowSeconds: num(record.duplicate_window_seconds, 60),
    duplicateMaxRepeats: num(record.duplicate_max_repeats, 3),
    maxMentions: num(record.max_mentions, 5),
    maxEmojis: num(record.max_emojis, 12),
    maxPunctuationRun: num(record.max_punctuation_run, 10),
    maxChars: num(record.max_chars, 4e3),
    newMemberGraceSeconds: num(record.new_member_grace_seconds, 300),
    filterMode: parseFilterMode(record.filter_mode),
    linkPolicy: parseLinkPolicy(record.link_policy),
    blockInvites: record.block_invites === true,
    blockContacts: record.block_contacts === true,
    blockForwards: record.block_forwards === true,
    maxLinks: num(record.max_links, 3),
    blockStickers: record.block_stickers === true,
    blockGifs: record.block_gifs === true,
    blockDocuments: record.block_documents === true,
    blockPhotos: record.block_photos === true,
    blockVideos: record.block_videos === true,
    moderationMode: parseModerationMode(record.moderation_mode),
    warnAction: parseWarnAction(record.warn_action),
    warnActionMinutes: num(record.warn_action_minutes, 60),
    muteDefaultMinutes: num(record.mute_default_minutes, 60),
    appealsEnabled: record.appeals_enabled !== false,
    goodbyeEnabled: record.goodbye_enabled === true,
    goodbyeText: String(record.goodbye_text ?? ""),
    welcomeCleanup: record.welcome_cleanup === true,
    welcomeRulesButton: record.welcome_rules_button === true,
    language: parseLanguage(record.language),
    description: String(record.description ?? ""),
    memberCount: num(record.member_count, 0),
    memberCountAt: String(record.member_count_at ?? ""),
    notificationsEnabled: record.notifications_enabled !== false,
    antilinkEnabled: record.antilink_enabled === true,
    welcomeEnabled: record.welcome_enabled === true,
    welcomeText: String(record.welcome_text ?? ""),
    rulesText: String(record.rules_text ?? ""),
    warnLimit: Number(record.warn_limit ?? DEFAULT_WARN_LIMIT),
    warnExpiryDays: Number(record.warn_expiry_days ?? DEFAULT_WARN_EXPIRY_DAYS),
    configVersion: Number(record.config_version ?? 1),
    permissionsOk: record.permissions_ok === true,
    permissionsDetail: String(record.permissions_detail ?? ""),
    permissionsCheckedAt: String(record.permissions_checked_at ?? ""),
    registeredBy: record.registered_by == null ? null : Number(record.registered_by),
    registeredAt: String(record.registered_at ?? ""),
    updatedBy: record.updated_by == null ? null : Number(record.updated_by),
    updatedAt: String(record.updated_at ?? "")
  };
}
function groupToRecord(config) {
  return {
    id: config.id,
    chat_id: config.chatId,
    title: config.title,
    chat_type: config.chatType,
    status: config.status,
    dry_run: config.dryRun,
    enforcement_enabled: config.enforcementEnabled,
    antispam_enabled: config.antispamEnabled,
    antispam_mode: config.antispamMode,
    flood_window_seconds: config.floodWindowSeconds,
    flood_max_messages: config.floodMaxMessages,
    duplicate_window_seconds: config.duplicateWindowSeconds,
    duplicate_max_repeats: config.duplicateMaxRepeats,
    max_mentions: config.maxMentions,
    max_emojis: config.maxEmojis,
    max_punctuation_run: config.maxPunctuationRun,
    max_chars: config.maxChars,
    new_member_grace_seconds: config.newMemberGraceSeconds,
    filter_mode: config.filterMode,
    link_policy: config.linkPolicy,
    block_invites: config.blockInvites,
    block_contacts: config.blockContacts,
    block_forwards: config.blockForwards,
    max_links: config.maxLinks,
    block_stickers: config.blockStickers,
    block_gifs: config.blockGifs,
    block_documents: config.blockDocuments,
    block_photos: config.blockPhotos,
    block_videos: config.blockVideos,
    moderation_mode: config.moderationMode,
    warn_action: config.warnAction,
    warn_action_minutes: config.warnActionMinutes,
    mute_default_minutes: config.muteDefaultMinutes,
    appeals_enabled: config.appealsEnabled,
    goodbye_enabled: config.goodbyeEnabled,
    goodbye_text: config.goodbyeText,
    welcome_cleanup: config.welcomeCleanup,
    welcome_rules_button: config.welcomeRulesButton,
    language: config.language,
    description: config.description,
    member_count: config.memberCount,
    member_count_at: config.memberCountAt,
    notifications_enabled: config.notificationsEnabled,
    antilink_enabled: config.antilinkEnabled,
    welcome_enabled: config.welcomeEnabled,
    welcome_text: config.welcomeText,
    rules_text: config.rulesText,
    warn_limit: config.warnLimit,
    warn_expiry_days: config.warnExpiryDays,
    config_version: config.configVersion,
    permissions_ok: config.permissionsOk,
    permissions_detail: config.permissionsDetail,
    permissions_checked_at: config.permissionsCheckedAt,
    registered_by: config.registeredBy,
    registered_at: config.registeredAt,
    updated_by: config.updatedBy,
    updated_at: config.updatedAt
  };
}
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
var GroupRepository = class {
  constructor(client) {
    this.client = client;
  }
  /**
   * Called after a configuration change commits. Set by the runtime to record a DNA
   * snapshot; a failure here never fails the change itself.
   */
  onConfigChange = null;
  /** Reads the entity, bypassing cache. Returns null on any failure (fail closed). */
  async fetchGroup(chatId) {
    try {
      const page = await this.client.filter({ chat_id: chatId }, { limit: 1 });
      const record = page?.items?.[0];
      return record ? toGroupConfig(record) : null;
    } catch {
      return null;
    }
  }
  /**
   * Cached read. `tier` decides how old an entry may be before it is refetched.
   * A failed refetch returns null rather than the stale value.
   */
  async getGroup(chatId, tier = "display") {
    const ttl = tier === "enforce" ? ENFORCE_TTL_MS : tier === "detect" ? DETECT_TTL_MS : DISPLAY_TTL_MS;
    const now = Date.now();
    const entry = cache.get(chatId);
    if (entry && now - entry.fetchedAt <= ttl) return entry.group;
    const pending = inFlight.get(chatId);
    if (pending) return pending;
    const fetchOnce = (async () => {
      try {
        return await this.fetchGroup(chatId);
      } finally {
        inFlight.delete(chatId);
      }
    })();
    inFlight.set(chatId, fetchOnce);
    const fresh = await fetchOnce;
    cacheSet(chatId, fresh, Date.now());
    return fresh;
  }
  /**
   * Authoritative read for an action gate. Always hits storage, so an unregistered
   * or disabled group cannot be authorised by a stale cache entry.
   */
  async getGroupForAction(chatId) {
    const fresh = await this.fetchGroup(chatId);
    cacheSet(chatId, fresh, Date.now());
    return fresh;
  }
  async listGroups(limit = 20) {
    try {
      const page = await this.client.filter({}, { limit });
      return (page?.items ?? []).map(toGroupConfig);
    } catch {
      return [];
    }
  }
  /** Creates or updates the registration. Costs one read plus one write. */
  async registerGroup(input) {
    const now = (/* @__PURE__ */ new Date()).toISOString();
    const existing = await this.fetchGroup(input.chatId);
    const base = {
      chat_id: input.chatId,
      title: input.title,
      chat_type: input.chatType,
      status: "active",
      // Registration never enables enforcement. Dry run stays on until an owner
      // explicitly turns it off in a later phase.
      dry_run: true,
      enforcement_enabled: false,
      permissions_ok: input.permissions.ok,
      permissions_detail: input.permissions.detail,
      permissions_checked_at: now,
      updated_by: input.actorId,
      updated_at: now,
      ...typeof input.memberCount === "number" ? { member_count: input.memberCount, member_count_at: now } : {}
    };
    let group;
    if (existing) {
      await this.client.update(existing.id, {
        ...base,
        config_version: existing.configVersion + 1
      });
      group = { ...existing, ...toGroupConfig({ ...base, config_version: existing.configVersion + 1, id: existing.id }) };
    } else {
      const created = await this.client.create({
        ...base,
        antispam_enabled: false,
        antilink_enabled: false,
        welcome_enabled: false,
        welcome_text: "",
        rules_text: "",
        warn_limit: DEFAULT_WARN_LIMIT,
        warn_expiry_days: DEFAULT_WARN_EXPIRY_DAYS,
        config_version: 1,
        registered_by: input.actorId,
        registered_at: now
      });
      group = toGroupConfig(created);
    }
    cacheSet(input.chatId, group, Date.now());
    return { created: !existing, group };
  }
  /** Unregister disables everything and invalidates the local cache entry. */
  /**
   * Generic single-record configuration patch. One implementation for every feature,
   * so filter, moderation and welcome settings cannot drift apart.
   */
  async patchConfig(chatId, patch, actorId) {
    const current = await this.fetchGroup(chatId);
    if (!current) return null;
    const updatedAt = (/* @__PURE__ */ new Date()).toISOString();
    await this.client.update(current.id, {
      ...patch,
      config_version: current.configVersion + 1,
      updated_by: actorId,
      updated_at: updatedAt
    });
    const next = toGroupConfig({
      ...groupToRecord(current),
      ...patch,
      config_version: current.configVersion + 1,
      updated_by: actorId,
      updated_at: updatedAt
    });
    cacheSet(chatId, next, Date.now());
    if (this.onConfigChange) {
      try {
        await this.onConfigChange(next, actorId);
      } catch {
      }
    }
    return next;
  }
  /** Moderation configuration patch. Delegates to patchConfig. */
  updateModerationConfig(chatId, patch, actorId) {
    return this.patchConfig(chatId, patch, actorId);
  }
  /** Filter configuration patch. Delegates to patchConfig. */
  updateFilterConfig(chatId, patch, actorId) {
    return this.patchConfig(chatId, patch, actorId);
  }
  /** Single-record update, so this never touches the shared bulk quota. */
  async setAntispamMode(chatId, mode, actorId) {
    const current = await this.fetchGroup(chatId);
    if (!current) return null;
    const updatedAt = (/* @__PURE__ */ new Date()).toISOString();
    await this.client.update(current.id, {
      antispam_mode: mode,
      antispam_enabled: mode !== "off",
      config_version: current.configVersion + 1,
      updated_by: actorId,
      updated_at: updatedAt
    });
    const next = {
      ...current,
      antispamMode: mode,
      antispamEnabled: mode !== "off",
      configVersion: current.configVersion + 1,
      updatedAt
    };
    cacheSet(chatId, next, Date.now());
    return next;
  }
  async unregisterGroup(chatId, actorId) {
    const existing = await this.fetchGroup(chatId);
    invalidateGroupCache(chatId);
    if (!existing) return false;
    await this.client.update(existing.id, {
      status: "unregistered",
      dry_run: true,
      enforcement_enabled: false,
      antispam_enabled: false,
      antilink_enabled: false,
      welcome_enabled: false,
      config_version: existing.configVersion + 1,
      updated_by: actorId,
      updated_at: (/* @__PURE__ */ new Date()).toISOString()
    });
    invalidateGroupCache(chatId);
    return true;
  }
};
export {
  DEFAULT_WARN_EXPIRY_DAYS,
  DEFAULT_WARN_LIMIT,
  DETECT_TTL_MS,
  DISPLAY_TTL_MS,
  ENFORCE_TTL_MS,
  GroupRepository,
  cacheSize,
  clearGroupCache,
  groupToRecord,
  invalidateGroupCache,
  toGroupConfig,
  verifyBotPermissions
};
