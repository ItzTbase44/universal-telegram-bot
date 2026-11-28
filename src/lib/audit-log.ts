// Read access to the moderation/config audit trail for the Activity Logs screen.
// Never returns message text: the entity only stores a hash and a length.

export interface AuditRow {
  action: string;
  actorId: number | null;
  chatId: number | null;
  outcome: string;
  dryRun: boolean;
  reason: string;
  at: string;
}

export interface AuditClient {
  filter(
    query: Record<string, unknown>,
    options?: { limit?: number; sort?: string },
  ): Promise<{ items?: Array<Record<string, unknown>> }>;
}

function mapRow(record: Record<string, unknown>): AuditRow {
  return {
    action: String(record.action ?? "unknown"),
    actorId: record.actor_id == null ? null : Number(record.actor_id),
    chatId: record.chat_id == null ? null : Number(record.chat_id),
    outcome: String(record.outcome ?? "unknown"),
    dryRun: record.dry_run !== false,
    reason: String(record.reason ?? ""),
    at: String(record.at ?? ""),
  };
}

export class AuditRepository {
  constructor(private readonly client: AuditClient) {}

  /** Newest first. Returns an empty list rather than throwing when storage is down. */
  async recent(limit = 8): Promise<AuditRow[]> {
    let rows: AuditRow[] = [];
    try {
      const page = await this.client.filter({}, { limit, sort: "-created_date" });
      rows = (page?.items ?? []).map(mapRow);
    } catch {
      try {
        const page = await this.client.filter({}, { limit });
        rows = (page?.items ?? []).map(mapRow);
      } catch {
        return [];
      }
    }
    return rows.sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0)).slice(0, limit);
  }
}
