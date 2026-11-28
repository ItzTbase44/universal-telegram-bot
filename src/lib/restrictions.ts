// Active mutes and bans, so an action can be lifted and expiry can be recovered.
//
// No cache: a restriction check decides whether someone is currently silenced, and a
// stale answer here would either silence an innocent member or let a muted one speak.

export interface Restriction {
  id: string;
  chatId: number;
  userId: number;
  kind: "mute" | "ban";
  reason: string;
  actorId: number | null;
  appliedAt: string;
  expiresAt: string;
  status: "active" | "lifted" | "expired";
}

export interface RestrictionStoreClient {
  filter(
    query: Record<string, unknown>,
    options?: { limit?: number },
  ): Promise<{ items?: Array<Record<string, unknown>> }>;
  create(data: Record<string, unknown>): Promise<Record<string, unknown>>;
  update(id: string, data: Record<string, unknown>): Promise<unknown>;
}

function toRestriction(record: Record<string, unknown>): Restriction {
  return {
    id: String(record.id ?? ""),
    chatId: Number(record.chat_id ?? 0),
    userId: Number(record.user_id ?? 0),
    kind: String(record.kind ?? "mute") === "ban" ? "ban" : "mute",
    reason: String(record.reason ?? ""),
    actorId: record.actor_id == null ? null : Number(record.actor_id),
    appliedAt: String(record.applied_at ?? ""),
    expiresAt: String(record.expires_at ?? ""),
    status: (["active", "lifted", "expired"] as const).includes(String(record.status) as "active")
      ? (String(record.status) as "active" | "lifted" | "expired")
      : "active",
  };
}

export class RestrictionRepository {
  constructor(private readonly client: RestrictionStoreClient) {}

  async active(chatId: number, userId: number): Promise<Restriction | null> {
    try {
      const page = await this.client.filter(
        { chat_id: chatId, user_id: userId, status: "active" },
        { limit: 5 },
      );
      const rows = (page.items ?? []).map(toRestriction).filter((row) => row.id.length > 0);
      return rows[0] ?? null;
    } catch {
      return null;
    }
  }

  async create(entry: {
    chatId: number; userId: number; kind: "mute" | "ban"; reason: string;
    actorId: number; expiresAt: string; eventId: string;
  }): Promise<string | null> {
    try {
      const created = await this.client.create({
        chat_id: entry.chatId,
        user_id: entry.userId,
        kind: entry.kind,
        reason: entry.reason.slice(0, 200),
        actor_id: entry.actorId,
        applied_at: new Date().toISOString(),
        expires_at: entry.expiresAt,
        status: "active",
        event_id: entry.eventId,
      });
      const id = String(created.id ?? "");
      return id.length > 0 ? id : null;
    } catch {
      return null;
    }
  }

  async close(
    id: string,
    status: "lifted" | "expired",
    by: number | null,
    appealId: string | null = null,
  ): Promise<boolean> {
    try {
      await this.client.update(id, {
        status,
        lifted_at: new Date().toISOString(),
        lifted_by: by,
        appeal_id: appealId,
      });
      return true;
    } catch {
      return false;
    }
  }

  /** Active rows whose expiry has passed. Used by expiry recovery. */
  async dueForExpiry(nowIso: string, limit = 50): Promise<Restriction[]> {
    try {
      const page = await this.client.filter(
        { status: "active", expires_at: { $gt: "", $lte: nowIso } },
        { limit },
      );
      return (page.items ?? []).map(toRestriction).filter((row) => row.id.length > 0 && row.expiresAt.length > 0);
    } catch {
      return [];
    }
  }
}
