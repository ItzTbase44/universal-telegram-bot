// Community access, favorites and configuration versioning.
//
// Access is never inferred from a stored role alone: a record here says "this person
// has been seen as an administrator", and every privileged screen still asks Telegram
// for the live answer. A revoked Telegram administrator therefore loses access
// immediately, even though the record remains for the audit trail.
//
// Cost: one bounded read per call. No listing is unbounded and no read is repeated
// inside a single screen.

export interface AccessRow {
  id?: string;
  chat_id: number;
  user_id: number;
  role?: string;
  active?: boolean;
  granted_at?: string;
  granted_by?: number;
  source?: string;
}

export interface AccessClient {
  filter(query: Record<string, unknown>, options?: { limit?: number }): Promise<{ items?: AccessRow[] }>;
  create(data: Record<string, unknown>): Promise<AccessRow>;
  update(id: string, data: Record<string, unknown>): Promise<unknown>;
}

export const ACCESS_ROLES = ["community_owner", "community_admin", "moderator"] as const;
export type AccessRole = (typeof ACCESS_ROLES)[number];

export function parseAccessRole(value: unknown): AccessRole {
  const role = String(value ?? "");
  return (ACCESS_ROLES as readonly string[]).includes(role) ? (role as AccessRole) : "community_admin";
}

export class CommunityAccessRepository {
  constructor(private readonly client: AccessClient) {}

  /** One read. Returns the active record for this user and community, if any. */
  async find(chatId: number, userId: number): Promise<AccessRow | null> {
    try {
      const page = await this.client.filter({ chat_id: chatId, user_id: userId }, { limit: 1 });
      const row = page?.items?.[0];
      return row ?? null;
    } catch {
      return null;
    }
  }

  /** Records that a user was verified as an administrator. Idempotent by design. */
  async grant(input: {
    chatId: number;
    userId: number;
    role?: AccessRole;
    grantedBy: number;
    source?: string;
  }): Promise<boolean> {
    const existing = await this.find(input.chatId, input.userId);
    const now = new Date().toISOString();
    try {
      if (existing?.id) {
        if (existing.active === true) return true;
        await this.client.update(existing.id, { active: true, granted_at: now, granted_by: input.grantedBy });
        return true;
      }
      await this.client.create({
        chat_id: input.chatId,
        user_id: input.userId,
        role: input.role ?? "community_admin",
        active: true,
        granted_at: now,
        granted_by: input.grantedBy,
        source: input.source ?? "telegram_admin_check",
      });
      return true;
    } catch {
      return false;
    }
  }

  /** Revokes the stored record. The live Telegram check is the real gate. */
  async revoke(chatId: number, userId: number): Promise<boolean> {
    const existing = await this.find(chatId, userId);
    if (!existing?.id) return false;
    try {
      await this.client.update(existing.id, { active: false, granted_at: new Date().toISOString() });
      return true;
    } catch {
      return false;
    }
  }

  /** Communities this user has been verified in. Bounded, active only. */
  async listForUser(userId: number, limit = 50): Promise<AccessRow[]> {
    try {
      const page = await this.client.filter({ user_id: userId, active: true }, { limit });
      return page?.items ?? [];
    } catch {
      return [];
    }
  }
}

export interface FavoriteRow {
  id?: string;
  user_id: number;
  chat_id: number;
  chat_type?: string;
  title?: string;
  active?: boolean;
  at?: string;
}

export interface FavoriteClient {
  filter(query: Record<string, unknown>, options?: { limit?: number }): Promise<{ items?: FavoriteRow[] }>;
  create(data: Record<string, unknown>): Promise<FavoriteRow>;
  update(id: string, data: Record<string, unknown>): Promise<unknown>;
}

export class FavoriteRepository {
  constructor(private readonly client: FavoriteClient) {}

  async list(userId: number, limit = 50): Promise<FavoriteRow[]> {
    try {
      const page = await this.client.filter({ user_id: userId, active: true }, { limit });
      return page?.items ?? [];
    } catch {
      return [];
    }
  }

  async isFavorite(userId: number, chatId: number): Promise<boolean> {
    try {
      const page = await this.client.filter({ user_id: userId, chat_id: chatId, active: true }, { limit: 1 });
      return (page?.items?.length ?? 0) > 0;
    } catch {
      return false;
    }
  }

  /** Adds or removes. Returns the new state, or null when the write failed. */
  async toggle(input: {
    userId: number;
    chatId: number;
    chatType: string;
    title: string;
  }): Promise<boolean | null> {
    try {
      const page = await this.client.filter(
        { user_id: input.userId, chat_id: input.chatId },
        { limit: 1 },
      );
      const existing = page?.items?.[0];
      const now = new Date().toISOString();
      if (existing?.id) {
        const next = existing.active !== true;
        await this.client.update(existing.id, { active: next, at: now, title: input.title });
        return next;
      }
      await this.client.create({
        user_id: input.userId,
        chat_id: input.chatId,
        chat_type: input.chatType,
        title: input.title,
        active: true,
        at: now,
      });
      return true;
    } catch {
      return null;
    }
  }
}

export interface ConfigVersionRow {
  id?: string;
  chat_id: number;
  version: number;
  config: string;
  changed_by?: number;
  reason?: string;
  at?: string;
}

export interface ConfigVersionClient {
  filter(query: Record<string, unknown>, options?: { limit?: number }): Promise<{ items?: ConfigVersionRow[] }>;
  create(data: Record<string, unknown>): Promise<ConfigVersionRow>;
  update?(id: string, patch: Record<string, unknown>): Promise<unknown>;
}

const CONFIG_RETENTION_DAYS = 180;

/**
 * Community DNA: an append-only snapshot of non-secret settings.
 * Snapshots are strings so the stored shape never has to match a live schema, and no
 * secret is ever part of the config object passed in.
 */
export class ConfigVersionRepository {
  constructor(private readonly client: ConfigVersionClient) {}

  async latest(chatId: number): Promise<ConfigVersionRow | null> {
    try {
      const page = await this.client.filter({ chat_id: chatId }, { limit: 1 });
      // Rows written before 0.6.9 carry chat id 0 and belong to no community. They must never
      // be treated as the latest version of anything.
      const rows = (page?.items ?? []).filter((row) => Number(row.chat_id) === chatId);
      if (rows.length === 0) return null;
      return [...rows].sort((a, b) => Number(b.version ?? 0) - Number(a.version ?? 0))[0] ?? null;
    } catch {
      return null;
    }
  }

  /** Newest first, bounded. Used by the history screen. */
  /**
   * Snapshots that belong to no community. They are unreadable as rollback targets and are
   * reported, not repaired by guesswork: nothing here can prove which chat wrote them.
   */
  async orphans(limit = 50): Promise<ConfigVersionRow[]> {
    try {
      const page = await this.client.filter({ chat_id: 0 }, { limit: Math.max(limit, 5) });
      return (page?.items ?? []).filter((row) => Number(row.chat_id) === 0).slice(0, limit);
    } catch {
      return [];
    }
  }

  /** Marks one orphan as quarantined. Idempotent: a second call changes nothing. */
  async quarantineOrphan(id: string, reason = "quarantined:orphan_chat_id_0"): Promise<boolean> {
    try {
      if (!this.client.update) return false;
      await this.client.update(id, { reason });
      return true;
    } catch {
      return false;
    }
  }

  async history(chatId: number, limit = 5): Promise<ConfigVersionRow[]> {
    try {
      const page = await this.client.filter({ chat_id: chatId }, { limit: Math.max(limit, 5) });
      return [...(page?.items ?? []).filter((row) => Number(row.chat_id) === chatId)]
        .sort((a, b) => Number(b.version ?? 0) - Number(a.version ?? 0))
        .slice(0, limit);
    } catch {
      return [];
    }
  }

  /** One stored version, or null. */
  async get(chatId: number, version: number): Promise<ConfigVersionRow | null> {
    const rows = await this.history(chatId, 50);
    return rows.find((row) => Number(row.version) === version) ?? null;
  }

  /** Records a new version. Returns the version number, or null when it was not stored. */
  async record(input: {
    chatId: number;
    config: Record<string, unknown>;
    changedBy: number;
    reason: string;
    /**
     * The community's own configuration version. Snapshots used to be numbered from a private
     * counter, so a group at version 9 had a snapshot labelled version 1 and rollback could not
     * target anything the interface displayed.
     */
    version?: number;
  }): Promise<number | null> {
    try {
      const previous = await this.latest(input.chatId);
      const version = Number(input.version ?? Number(previous?.version ?? 0) + 1);
      await this.client.create({
        chat_id: input.chatId,
        version,
        config: JSON.stringify(input.config).slice(0, 4000),
        changed_by: input.changedBy,
        reason: input.reason.slice(0, 120),
        at: new Date().toISOString(),
        expires_at: new Date(Date.now() + CONFIG_RETENTION_DAYS * 86_400_000).toISOString(),
      });
      return version;
    } catch {
      return null;
    }
  }
}

/** The non-secret part of a community configuration, for DNA snapshots and export. */
export function dnaOf(group: {
  chatId: number;
  title: string;
  chatType: string;
  status: string;
  dryRun: boolean;
  antispamEnabled: boolean;
  antispamMode: string;
  filterMode: string;
  linkPolicy: string;
  moderationMode: string;
  warnAction: string;
  warnLimit?: number;
  welcomeEnabled?: boolean;
  goodbyeEnabled?: boolean;
  language: string;
  description: string;
  memberCount: number;
}): Record<string, unknown> {
  return {
    chat_id: group.chatId,
    title: group.title,
    chat_type: group.chatType,
    status: group.status,
    dry_run: group.dryRun,
    antispam_enabled: group.antispamEnabled,
    antispam_mode: group.antispamMode,
    filter_mode: group.filterMode,
    link_policy: group.linkPolicy,
    moderation_mode: group.moderationMode,
    warn_action: group.warnAction,
    warn_limit: group.warnLimit ?? null,
    welcome_enabled: group.welcomeEnabled ?? false,
    goodbye_enabled: group.goodbyeEnabled ?? false,
    language: group.language,
    description: group.description,
    member_count: group.memberCount,
  };
}
