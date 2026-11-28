// Channel configuration store.
//
// Deliberately separate from TelegramGroup: a channel row and a group row never share a
// table, so a channel administrator can never reach group configuration or the reverse.
//
// There is no unique constraint on the platform, so duplicate prevention is a read before
// write. A race could still create two rows; every read resolves duplicates the same way
// and the limitation is documented rather than hidden.

export type ChannelStatus = "active" | "disabled" | "unregistered";

export interface ChannelConfig {
  id: string;
  chatId: number;
  title: string;
  chatType: string;
  description: string;
  status: ChannelStatus;
  registeredAt: string;
  registeredBy: number;
  configVersion: number;
  postMonitoring: boolean;
  notificationsEnabled: boolean;
  featureEnabled: boolean;
  permissionsOk: boolean;
  permissionsDetail: string;
  permissionsCheckedAt: string;
  memberCount: number;
  memberCountAt: string;
}

export interface ChannelStoreClient {
  filter(
    query: Record<string, unknown>,
    options?: { limit?: number; sort?: string },
  ): Promise<{ items?: Array<Record<string, unknown>> }>;
  create(data: Record<string, unknown>): Promise<Record<string, unknown>>;
  update(id: string, data: Record<string, unknown>): Promise<unknown>;
}

function parseStatus(value: unknown): ChannelStatus {
  const raw = String(value ?? "").trim().toLowerCase();
  return raw === "active" || raw === "disabled" ? raw : "unregistered";
}

export function toChannelConfig(record: Record<string, unknown>): ChannelConfig {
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
    memberCountAt: String(record.member_count_at ?? ""),
  };
}

export class ChannelRepository {
  constructor(private readonly client: ChannelStoreClient) {}

  /** No cache: channel operations are rare, and a stale row could authorise the wrong one. */
  async get(chatId: number): Promise<ChannelConfig | null> {
    try {
      const page = await this.client.filter({ chat_id: chatId }, { limit: 5 });
      const rows = (page.items ?? []).map(toChannelConfig).filter((row) => row.id.length > 0);
      if (rows.length === 0) return null;
      return rows.find((row) => row.status !== "unregistered") ?? rows[0] ?? null;
    } catch {
      return null;
    }
  }

  async list(limit = 20): Promise<ChannelConfig[]> {
    try {
      const page = await this.client.filter({}, { limit, sort: "-registered_at" });
      const seen = new Set<number>();
      const out: ChannelConfig[] = [];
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

  async register(input: {
    chatId: number; title: string; chatType: string; description: string;
    by: number; permissionsOk: boolean; permissionsDetail: string; memberCount: number;
  }): Promise<ChannelConfig | null> {
    try {
      const existing = await this.get(input.chatId);
      if (existing) {
        // Re-registering refreshes the row rather than creating a second one.
        await this.client.update(existing.id, {
          title: input.title,
          chat_type: input.chatType,
          description: input.description,
          status: "active",
          permissions_ok: input.permissionsOk,
          permissions_detail: input.permissionsDetail,
          permissions_checked_at: new Date().toISOString(),
          member_count: input.memberCount,
          member_count_at: new Date().toISOString(),
          updated_by: input.by,
          updated_at: new Date().toISOString(),
          config_version: existing.configVersion + 1,
        });
        return this.get(input.chatId);
      }
      const created = await this.client.create({
        chat_id: input.chatId,
        title: input.title,
        chat_type: input.chatType,
        description: input.description,
        status: "active",
        registered_at: new Date().toISOString(),
        registered_by: input.by,
        config_version: 1,
        post_monitoring: false,
        notifications_enabled: true,
        feature_enabled: true,
        permissions_ok: input.permissionsOk,
        permissions_detail: input.permissionsDetail,
        permissions_checked_at: new Date().toISOString(),
        member_count: input.memberCount,
        member_count_at: new Date().toISOString(),
        updated_by: input.by,
        updated_at: new Date().toISOString(),
      });
      return String(created.id ?? "").length > 0 ? this.get(input.chatId) : null;
    } catch {
      return null;
    }
  }

  async unregister(chatId: number): Promise<boolean> {
    try {
      const existing = await this.get(chatId);
      if (!existing) return false;
      await this.client.update(existing.id, {
        status: "unregistered",
        updated_at: new Date().toISOString(),
      });
      return true;
    } catch {
      return false;
    }
  }

  async patchConfig(
    chatId: number,
    patch: Record<string, unknown>,
    actorId: number,
  ): Promise<ChannelConfig | null> {
    try {
      const existing = await this.get(chatId);
      if (!existing) return null;
      await this.client.update(existing.id, {
        ...patch,
        config_version: existing.configVersion + 1,
        updated_by: actorId,
        updated_at: new Date().toISOString(),
      });
      return this.get(chatId);
    } catch {
      return null;
    }
  }
}
