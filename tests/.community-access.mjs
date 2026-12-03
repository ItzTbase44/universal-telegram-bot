// src/lib/community-access.ts
var ACCESS_ROLES = ["community_owner", "community_admin", "moderator"];
function parseAccessRole(value) {
  const role = String(value ?? "");
  return ACCESS_ROLES.includes(role) ? role : "community_admin";
}
var CommunityAccessRepository = class {
  constructor(client) {
    this.client = client;
  }
  /** One read. Returns the active record for this user and community, if any. */
  async find(chatId, userId) {
    try {
      const page = await this.client.filter({ chat_id: chatId, user_id: userId }, { limit: 1 });
      const row = page?.items?.[0];
      return row ?? null;
    } catch {
      return null;
    }
  }
  /** Records that a user was verified as an administrator. Idempotent by design. */
  async grant(input) {
    const existing = await this.find(input.chatId, input.userId);
    const now = (/* @__PURE__ */ new Date()).toISOString();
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
        source: input.source ?? "telegram_admin_check"
      });
      return true;
    } catch {
      return false;
    }
  }
  /** Revokes the stored record. The live Telegram check is the real gate. */
  async revoke(chatId, userId) {
    const existing = await this.find(chatId, userId);
    if (!existing?.id) return false;
    try {
      await this.client.update(existing.id, { active: false, granted_at: (/* @__PURE__ */ new Date()).toISOString() });
      return true;
    } catch {
      return false;
    }
  }
  /** Communities this user has been verified in. Bounded, active only. */
  async listForUser(userId, limit = 50) {
    try {
      const page = await this.client.filter({ user_id: userId, active: true }, { limit });
      return page?.items ?? [];
    } catch {
      return [];
    }
  }
};
var FavoriteRepository = class {
  constructor(client) {
    this.client = client;
  }
  async list(userId, limit = 50) {
    try {
      const page = await this.client.filter({ user_id: userId, active: true }, { limit });
      return page?.items ?? [];
    } catch {
      return [];
    }
  }
  async isFavorite(userId, chatId) {
    try {
      const page = await this.client.filter({ user_id: userId, chat_id: chatId, active: true }, { limit: 1 });
      return (page?.items?.length ?? 0) > 0;
    } catch {
      return false;
    }
  }
  /** Adds or removes. Returns the new state, or null when the write failed. */
  async toggle(input) {
    try {
      const page = await this.client.filter(
        { user_id: input.userId, chat_id: input.chatId },
        { limit: 1 }
      );
      const existing = page?.items?.[0];
      const now = (/* @__PURE__ */ new Date()).toISOString();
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
        at: now
      });
      return true;
    } catch {
      return null;
    }
  }
};
var CONFIG_RETENTION_DAYS = 180;
var ConfigVersionRepository = class {
  constructor(client) {
    this.client = client;
  }
  async latest(chatId) {
    try {
      const page = await this.client.filter({ chat_id: chatId }, { limit: 1 });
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
  async orphans(limit = 50) {
    try {
      const page = await this.client.filter({ chat_id: 0 }, { limit: Math.max(limit, 5) });
      return (page?.items ?? []).filter((row) => Number(row.chat_id) === 0).slice(0, limit);
    } catch {
      return [];
    }
  }
  /** Marks one orphan as quarantined. Idempotent: a second call changes nothing. */
  async quarantineOrphan(id, reason = "quarantined:orphan_chat_id_0") {
    try {
      if (!this.client.update) return false;
      await this.client.update(id, { reason });
      return true;
    } catch {
      return false;
    }
  }
  async history(chatId, limit = 5) {
    try {
      const page = await this.client.filter({ chat_id: chatId }, { limit: Math.max(limit, 5) });
      return [...(page?.items ?? []).filter((row) => Number(row.chat_id) === chatId)].sort((a, b) => Number(b.version ?? 0) - Number(a.version ?? 0)).slice(0, limit);
    } catch {
      return [];
    }
  }
  /** One stored version, or null. */
  async get(chatId, version) {
    const rows = await this.history(chatId, 50);
    return rows.find((row) => Number(row.version) === version) ?? null;
  }
  /** Records a new version. Returns the version number, or null when it was not stored. */
  async record(input) {
    try {
      const previous = await this.latest(input.chatId);
      const version = Number(input.version ?? Number(previous?.version ?? 0) + 1);
      await this.client.create({
        chat_id: input.chatId,
        version,
        config: JSON.stringify(input.config).slice(0, 4e3),
        changed_by: input.changedBy,
        reason: input.reason.slice(0, 120),
        at: (/* @__PURE__ */ new Date()).toISOString(),
        expires_at: new Date(Date.now() + CONFIG_RETENTION_DAYS * 864e5).toISOString()
      });
      return version;
    } catch {
      return null;
    }
  }
};
function dnaOf(group) {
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
    member_count: group.memberCount
  };
}
export {
  ACCESS_ROLES,
  CommunityAccessRepository,
  ConfigVersionRepository,
  FavoriteRepository,
  dnaOf,
  parseAccessRole
};
