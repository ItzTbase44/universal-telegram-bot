// src/lib/permissions.ts
var RANK = ["owner", "super_admin", "group_admin", "moderator", "trusted", "member"];
function parseRole(value) {
  const raw = String(value ?? "").trim().toLowerCase();
  return RANK.includes(raw) ? raw : "member";
}

// src/lib/adminroles.ts
var GRANTABLE_ROLES = ["group_admin", "moderator", "trusted"];
function isGrantable(role) {
  return GRANTABLE_ROLES.includes(role);
}
function toRole(record) {
  return {
    id: String(record.id ?? ""),
    chatId: Number(record.chat_id ?? 0),
    userId: Number(record.user_id ?? 0),
    role: parseRole(record.role),
    active: record.active !== false,
    grantedAt: String(record.granted_at ?? ""),
    grantedBy: record.granted_by == null ? null : Number(record.granted_by)
  };
}
var AdminRoleRepository = class {
  constructor(client) {
    this.client = client;
  }
  async list(chatId, limit = 50) {
    try {
      const page = await this.client.filter({ chat_id: chatId, active: true }, { limit });
      return (page.items ?? []).map(toRole).filter((row) => row.id.length > 0 && row.userId > 0);
    } catch {
      return [];
    }
  }
  async find(chatId, userId) {
    try {
      const page = await this.client.filter({ chat_id: chatId, user_id: userId, active: true }, { limit: 1 });
      const rows = (page.items ?? []).map(toRole).filter((row) => row.id.length > 0);
      return rows[0] ?? null;
    } catch {
      return null;
    }
  }
  async grant(chatId, userId, role, by) {
    if (!isGrantable(role)) return false;
    try {
      const existing = await this.find(chatId, userId);
      if (existing) {
        await this.client.update(existing.id, {
          role,
          active: true,
          granted_at: (/* @__PURE__ */ new Date()).toISOString(),
          granted_by: by
        });
        return true;
      }
      await this.client.create({
        chat_id: chatId,
        user_id: userId,
        role,
        active: true,
        granted_at: (/* @__PURE__ */ new Date()).toISOString(),
        granted_by: by
      });
      return true;
    } catch {
      return false;
    }
  }
  async revoke(chatId, userId) {
    try {
      const existing = await this.find(chatId, userId);
      if (!existing) return false;
      await this.client.update(existing.id, { active: false });
      return true;
    } catch {
      return false;
    }
  }
};
export {
  AdminRoleRepository,
  GRANTABLE_ROLES,
  isGrantable
};
