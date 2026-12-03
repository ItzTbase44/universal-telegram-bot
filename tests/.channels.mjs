// src/lib/channels.ts
function parseStatus(value) {
  const raw = String(value ?? "").trim().toLowerCase();
  return raw === "active" || raw === "disabled" ? raw : "unregistered";
}
function toChannelConfig(record) {
  return {
    id: String(record.id ?? ""),
    chatId: Number(record.chat_id ?? 0),
    title: String(record.title ?? ""),
    chatType: String(record.chat_type ?? ""),
    description: String(record.description ?? ""),
    status: parseStatus(record.status),
    registeredAt: String(record.registered_at ?? ""),
    registeredBy: Number(record.registered_by ?? 0),
    configVersion: Number(record.config_version ?? 0),
    postMonitoring: record.post_monitoring === true,
    notificationsEnabled: record.notifications_enabled !== false,
    featureEnabled: record.feature_enabled !== false,
    permissionsOk: record.permissions_ok === true,
    permissionsDetail: String(record.permissions_detail ?? ""),
    permissionsCheckedAt: String(record.permissions_checked_at ?? ""),
    memberCount: Number(record.member_count ?? 0),
    memberCountAt: String(record.member_count_at ?? "")
  };
}
var ChannelRepository = class {
  constructor(client) {
    this.client = client;
  }
  /** No cache: channel operations are rare, and a stale row could authorise the wrong one. */
  async get(chatId) {
    try {
      const page = await this.client.filter({ chat_id: chatId }, { limit: 5 });
      const rows = (page.items ?? []).map(toChannelConfig).filter((row) => row.id.length > 0);
      if (rows.length === 0) return null;
      return rows.find((row) => row.status !== "unregistered") ?? rows[0] ?? null;
    } catch {
      return null;
    }
  }
  async list(limit = 20) {
    try {
      const page = await this.client.filter({}, { limit, sort: "-registered_at" });
      const seen = /* @__PURE__ */ new Set();
      const out = [];
      for (const row of (page.items ?? []).map(toChannelConfig)) {
        if (row.id.length === 0 || row.status === "unregistered") continue;
        if (seen.has(row.chatId)) continue;
        seen.add(row.chatId);
        out.push(row);
      }
      return out;
    } catch {
      return [];
    }
  }
  async register(input) {
    try {
      const existing = await this.get(input.chatId);
      if (existing) {
        await this.client.update(existing.id, {
          title: input.title,
          chat_type: input.chatType,
          description: input.description,
          status: "active",
          permissions_ok: input.permissionsOk,
          permissions_detail: input.permissionsDetail,
          permissions_checked_at: (/* @__PURE__ */ new Date()).toISOString(),
          member_count: input.memberCount,
          member_count_at: (/* @__PURE__ */ new Date()).toISOString(),
          updated_by: input.by,
          updated_at: (/* @__PURE__ */ new Date()).toISOString(),
          config_version: existing.configVersion + 1
        });
        return this.get(input.chatId);
      }
      const created = await this.client.create({
        chat_id: input.chatId,
        title: input.title,
        chat_type: input.chatType,
        description: input.description,
        status: "active",
        registered_at: (/* @__PURE__ */ new Date()).toISOString(),
        registered_by: input.by,
        config_version: 1,
        post_monitoring: false,
        notifications_enabled: true,
        feature_enabled: true,
        permissions_ok: input.permissionsOk,
        permissions_detail: input.permissionsDetail,
        permissions_checked_at: (/* @__PURE__ */ new Date()).toISOString(),
        member_count: input.memberCount,
        member_count_at: (/* @__PURE__ */ new Date()).toISOString(),
        updated_by: input.by,
        updated_at: (/* @__PURE__ */ new Date()).toISOString()
      });
      return String(created.id ?? "").length > 0 ? this.get(input.chatId) : null;
    } catch {
      return null;
    }
  }
  async unregister(chatId) {
    try {
      const existing = await this.get(chatId);
      if (!existing) return false;
      await this.client.update(existing.id, {
        status: "unregistered",
        updated_at: (/* @__PURE__ */ new Date()).toISOString()
      });
      return true;
    } catch {
      return false;
    }
  }
  async patchConfig(chatId, patch, actorId) {
    try {
      const existing = await this.get(chatId);
      if (!existing) return null;
      await this.client.update(existing.id, {
        ...patch,
        config_version: existing.configVersion + 1,
        updated_by: actorId,
        updated_at: (/* @__PURE__ */ new Date()).toISOString()
      });
      return this.get(chatId);
    } catch {
      return null;
    }
  }
};
export {
  ChannelRepository,
  toChannelConfig
};
