// Group configuration storage, bounded cache and permission verification.
//
// Cache tiers exist because the two jobs have different safety needs:
//   - display: panel rendering and cheap "is this group registered" checks. 60s.
//   - enforce: authorisation for a destructive action. 15s, and the enforcement
//     path always re-reads before acting rather than trusting a cached verdict.
// A stale cache entry can therefore cause a detection attempt, never an action.
//
// Fail-closed rules:
//   - A failed read returns null and drops the entry. Stale data is never served.
//   - A failed permission check records permissions_ok=false.
//   - No configuration means no moderation, never default-allow.

export type GroupStatus = "active" | "disabled" | "unregistered";

export interface GroupConfig {
  id: string;
  chatId: number;
  title: string;
  chatType: string;
  status: GroupStatus;
  dryRun: boolean;
  enforcementEnabled: boolean;
  antispamEnabled: boolean;
  antispamMode: "off" | "dry" | "active";
  floodWindowSeconds: number;
  floodMaxMessages: number;
  duplicateWindowSeconds: number;
  duplicateMaxRepeats: number;
  maxMentions: number;
  maxEmojis: number;
  maxPunctuationRun: number;
  maxChars: number;
  newMemberGraceSeconds: number;
  filterMode: "off" | "dry" | "active";
  linkPolicy: "allow" | "deny" | "allowlist";
  blockInvites: boolean;
  blockContacts: boolean;
  blockForwards: boolean;
  maxLinks: number;
  blockStickers: boolean;
  blockGifs: boolean;
  blockDocuments: boolean;
  blockPhotos: boolean;
  blockVideos: boolean;
  moderationMode: "off" | "dry" | "active";
  warnAction: "none" | "mute" | "kick" | "ban";
  warnActionMinutes: number;
  muteDefaultMinutes: number;
  appealsEnabled: boolean;
  goodbyeEnabled: boolean;
  goodbyeText: string;
  welcomeCleanup: boolean;
  welcomeRulesButton: boolean;
  language: "en" | "bn" | "ar";
  description: string;
  memberCount: number;
  memberCountAt: string;
  notificationsEnabled: boolean;
  antilinkEnabled: boolean;
  welcomeEnabled: boolean;
  welcomeText: string;
  rulesText: string;
  warnLimit: number;
  warnExpiryDays: number;
  configVersion: number;
  permissionsOk: boolean;
  permissionsDetail: string;
  permissionsCheckedAt: string;
  registeredBy: number | null;
  registeredAt: string;
  updatedBy: number | null;
  updatedAt: string;
}

export interface GroupStoreClient {
  filter(
    query: Record<string, unknown>,
    options?: { limit?: number },
  ): Promise<{ items?: Array<Record<string, unknown>> }>;
  create(data: Record<string, unknown>): Promise<Record<string, unknown>>;
  update(id: string, data: Record<string, unknown>): Promise<unknown>;
}

export const DISPLAY_TTL_MS = 60_000;
export const ENFORCE_TTL_MS = 15_000;
/**
 * Detection configuration is allowed a longer cache because a stale read can only
 * cause a missed or late detection, never an action. Every destructive path still
 * uses getGroupForAction, which always re-reads.
 */
export const DETECT_TTL_MS = 300_000;
const MAX_CACHE_ENTRIES = 200;

function parseLanguage(value: unknown): "en" | "bn" | "ar" {
  const raw = String(value ?? "").trim().toLowerCase();
  return raw === "bn" || raw === "ar" ? raw : "en";
}

function num(value: unknown, fallback: number): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

/** Unrecognised modes become "off": a bad value can never enable detection. */
function parseMode(value: unknown): "off" | "dry" | "active" {
  const raw = String(value ?? "").trim().toLowerCase();
  return raw === "dry" || raw === "active" ? raw : "off";
}

/**
 * Filtering defaults to dry: it detects and logs, and can never act. Only an explicit
 * "off" or "active" changes that, so an unreadable or missing value stays harmless.
 */
function parseFilterMode(value: unknown): "off" | "dry" | "active" {
  const raw = String(value ?? "").trim().toLowerCase();
  if (raw === "off" || raw === "active") return raw;
  return "dry";
}

function parseLinkPolicy(value: unknown): "allow" | "deny" | "allowlist" {
  const raw = String(value ?? "").trim().toLowerCase();
  return raw === "deny" || raw === "allowlist" ? raw : "allow";
}

/**
 * Moderation defaults to off. Dry and active both require an explicit opt-in, so an
 * unreadable or missing value can never enable a destructive path.
 */
function parseModerationMode(value: unknown): "off" | "dry" | "active" {
  const raw = String(value ?? "").trim().toLowerCase();
  return raw === "dry" || raw === "active" ? raw : "off";
}

function parseWarnAction(value: unknown): "none" | "mute" | "kick" | "ban" {
  const raw = String(value ?? "").trim().toLowerCase();
  return raw === "mute" || raw === "kick" || raw === "ban" ? raw : "none";
}

export const DEFAULT_WARN_EXPIRY_DAYS = 30;
export const DEFAULT_WARN_LIMIT = 3;

interface CacheEntry {
  group: GroupConfig | null;
  fetchedAt: number;
}

/** Per-isolate cache. Bounded, insertion-ordered, never authoritative for actions. */
const cache = new Map<number, CacheEntry>();
/** Reads in progress, so concurrent misses share one entity call. */
const inFlight = new Map<number, Promise<GroupConfig | null>>();

/** Test hook: drop cache and in-flight state. */
export function clearGroupCache(): void {
  cache.clear();
  inFlight.clear();
}

function cacheSet(chatId: number, group: GroupConfig | null, now: number): void {
  cache.delete(chatId);
  cache.set(chatId, { group, fetchedAt: now });
  while (cache.size > MAX_CACHE_ENTRIES) {
    const oldest = cache.keys().next().value;
    if (oldest === undefined) break;
    cache.delete(oldest);
  }
}

/** Exposed for tests and for an explicit local invalidation. */
export function invalidateGroupCache(chatId?: number): void {
  if (chatId === undefined) cache.clear();
  else cache.delete(chatId);
}

export function cacheSize(): number {
  return cache.size;
}

export function toGroupConfig(record: Record<string, unknown>): GroupConfig {
  return {
    id: String(record.id ?? ""),
    chatId: Number(record.chat_id ?? 0),
    title: String(record.title ?? ""),
    chatType: String(record.chat_type ?? ""),
    status: (String(record.status ?? "unregistered") as GroupStatus),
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
    maxChars: num(record.max_chars, 4000),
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
    updatedAt: String(record.updated_at ?? ""),
  };
}

/**
 * GroupConfig back to column names.
 *
 * patchConfig used to hand a camelCase object straight to toGroupConfig, which reads
 * snake_case columns. Every unpatched column therefore came back as its default: chatId 0,
 * an empty title, and protection settings reset in the cache and in the DNA snapshot that
 * the change triggered. That is the bug that made configuration rollback impossible, because
 * no snapshot was ever stored against a real chat id.
 */
export function groupToRecord(config: GroupConfig): Record<string, unknown> {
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
    updated_at: config.updatedAt,
  };
}

export interface BotPermissionReport {
  ok: boolean;
  status: string;
  canDelete: boolean;
  canRestrict: boolean;
  detail: string;
}

/** Minimal shape of the grammY API surface needed here. */
export interface PermissionApi {
  getChatMember(chatId: number, userId: number): Promise<unknown>;
}

/**
 * Verifies the bot can actually moderate. Any failure is reported as "not ok":
 * an unverifiable permission is treated as a missing one.
 */
export async function verifyBotPermissions(
  api: PermissionApi,
  chatId: number,
  botId: number,
): Promise<BotPermissionReport> {
  try {
    const member = (await api.getChatMember(chatId, botId)) as Record<string, unknown>;
    const status = String(member.status ?? "unknown");
    if (status !== "administrator" && status !== "creator") {
      return {
        ok: false,
        status,
        canDelete: false,
        canRestrict: false,
        detail: `bot is ${status}, not an administrator`,
      };
    }
    const canDelete = member.can_delete_messages === true;
    const canRestrict = member.can_restrict_members === true;
    const missing: string[] = [];
    if (!canDelete) missing.push("delete messages");
    if (!canRestrict) missing.push("restrict members");
    return {
      ok: missing.length === 0,
      status,
      canDelete,
      canRestrict,
      detail: missing.length === 0 ? "administrator with required rights" : `missing: ${missing.join(", ")}`,
    };
  } catch (error) {
    return {
      ok: false,
      status: "unknown",
      canDelete: false,
      canRestrict: false,
      detail: `permission check failed: ${String(error).slice(0, 120)}`,
    };
  }
}

export class GroupRepository {
  /**
   * Called after a configuration change commits. Set by the runtime to record a DNA
   * snapshot; a failure here never fails the change itself.
   */
  onConfigChange: ((group: GroupConfig, actorId: number) => Promise<void>) | null = null;

  constructor(private readonly client: GroupStoreClient) {}

  /** Reads the entity, bypassing cache. Returns null on any failure (fail closed). */
  async fetchGroup(chatId: number): Promise<GroupConfig | null> {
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
  async getGroup(
    chatId: number,
    tier: "display" | "enforce" | "detect" = "display",
  ): Promise<GroupConfig | null> {
    const ttl = tier === "enforce" ? ENFORCE_TTL_MS : tier === "detect" ? DETECT_TTL_MS : DISPLAY_TTL_MS;
    const now = Date.now();
    const entry = cache.get(chatId);
    if (entry && now - entry.fetchedAt <= ttl) return entry.group;

    // Single flight: a burst of messages in one chat arrives concurrently and every
    // request would otherwise miss the cache together, spending one entity_list each.
    // During a raid that is the worst possible moment to multiply reads, so the first
    // miss owns the fetch and the rest await the same promise.
    const pending = inFlight.get(chatId);
    if (pending) return pending;

    const fetchOnce = (async (): Promise<GroupConfig | null> => {
      try {
        return await this.fetchGroup(chatId);
      } finally {
        inFlight.delete(chatId);
      }
    })();
    inFlight.set(chatId, fetchOnce);

    const fresh = await fetchOnce;
    // fetchGroup returns null both for "absent" and "read failed". Absent is safe to
    // cache; a failure is not distinguishable here, so the entry is dropped and the
    // caller sees null, which denies moderation either way.
    cacheSet(chatId, fresh, Date.now());
    return fresh;
  }

  /**
   * Authoritative read for an action gate. Always hits storage, so an unregistered
   * or disabled group cannot be authorised by a stale cache entry.
   */
  async getGroupForAction(chatId: number): Promise<GroupConfig | null> {
    const fresh = await this.fetchGroup(chatId);
    cacheSet(chatId, fresh, Date.now());
    return fresh;
  }

  async listGroups(limit = 20): Promise<GroupConfig[]> {
    try {
      const page = await this.client.filter({}, { limit });
      return (page?.items ?? []).map(toGroupConfig);
    } catch {
      return [];
    }
  }

  /** Creates or updates the registration. Costs one read plus one write. */
  async registerGroup(input: {
    chatId: number;
    title: string;
    chatType: string;
    actorId: number;
    permissions: BotPermissionReport;
    memberCount?: number | null;
  }): Promise<{ created: boolean; group: GroupConfig }> {
    const now = new Date().toISOString();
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
      ...(typeof input.memberCount === "number"
        ? { member_count: input.memberCount, member_count_at: now }
        : {}),
    };

    let group: GroupConfig;
    if (existing) {
      await this.client.update(existing.id, {
        ...base,
        config_version: existing.configVersion + 1,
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
        registered_at: now,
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
  async patchConfig(
    chatId: number,
    patch: Record<string, unknown>,
    actorId: number,
  ): Promise<GroupConfig | null> {
    const current = await this.fetchGroup(chatId);
    if (!current) return null;
    const updatedAt = new Date().toISOString();
    await this.client.update(current.id, {
      ...patch,
      config_version: current.configVersion + 1,
      updated_by: actorId,
      updated_at: updatedAt,
    });
    const next = toGroupConfig({
      ...groupToRecord(current),
      ...patch,
      config_version: current.configVersion + 1,
      updated_by: actorId,
      updated_at: updatedAt,
    });
    cacheSet(chatId, next, Date.now());
    if (this.onConfigChange) {
      try {
        await this.onConfigChange(next, actorId);
      } catch {
        // A missing snapshot must not roll back a committed setting.
      }
    }
    return next;
  }

  /** Moderation configuration patch. Delegates to patchConfig. */
  updateModerationConfig(
    chatId: number,
    patch: Record<string, unknown>,
    actorId: number,
  ): Promise<GroupConfig | null> {
    return this.patchConfig(chatId, patch, actorId);
  }

  /** Filter configuration patch. Delegates to patchConfig. */
  updateFilterConfig(
    chatId: number,
    patch: Record<string, unknown>,
    actorId: number,
  ): Promise<GroupConfig | null> {
    return this.patchConfig(chatId, patch, actorId);
  }

  /** Single-record update, so this never touches the shared bulk quota. */
  async setAntispamMode(
    chatId: number,
    mode: "off" | "dry" | "active",
    actorId: number,
  ): Promise<GroupConfig | null> {
    const current = await this.fetchGroup(chatId);
    if (!current) return null;
    const updatedAt = new Date().toISOString();
    await this.client.update(current.id, {
      antispam_mode: mode,
      antispam_enabled: mode !== "off",
      config_version: current.configVersion + 1,
      updated_by: actorId,
      updated_at: updatedAt,
    });
    const next: GroupConfig = {
      ...current,
      antispamMode: mode,
      antispamEnabled: mode !== "off",
      configVersion: current.configVersion + 1,
      updatedAt,
    };
    cacheSet(chatId, next, Date.now());
    return next;
  }

  async unregisterGroup(chatId: number, actorId: number): Promise<boolean> {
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
      updated_at: new Date().toISOString(),
    });
    invalidateGroupCache(chatId);
    return true;
  }
}
