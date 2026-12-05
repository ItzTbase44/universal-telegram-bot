// NEXUS STUDIO persistence: one row per composed post, from draft to published.
//
// The row is written BEFORE the Telegram call so an uncertain publish leaves a trace instead of
// vanishing, and it is never retried automatically once it reaches UNCERTAIN.

export type StudioStatus = "DRAFT" | "PUBLISHING" | "PUBLISHED" | "FAILED" | "UNCERTAIN";

export interface StudioPost {
  id: string;
  actorId: number;
  body: string;
  destChatId: number;
  title: string;
  status: StudioStatus;
  telegramMessageId: number;
  error: string;
  publishedAt: string;
  createdAt: string;
  mediaKind: string;
  fileId: string;
}

export interface StudioClient {
  filter(query: Record<string, unknown>, options?: { limit?: number; sort?: string }): Promise<{ items?: Array<Record<string, unknown>> }>;
  create(data: Record<string, unknown>): Promise<Record<string, unknown>>;
  update(id: string, data: Record<string, unknown>): Promise<Record<string, unknown>>;
}

const STATUSES: StudioStatus[] = ["DRAFT", "PUBLISHING", "PUBLISHED", "FAILED", "UNCERTAIN"];

export function parseStudioStatus(value: unknown): StudioStatus {
  const raw = String(value ?? "").toUpperCase();
  return (STATUSES as string[]).includes(raw) ? (raw as StudioStatus) : "DRAFT";
}

export function mapPost(record: Record<string, unknown>): StudioPost {
  return {
    id: String(record.id ?? ""),
    actorId: Number(record.actor_id ?? 0),
    body: String(record.body ?? ""),
    destChatId: Number(record.dest_chat_id ?? 0),
    title: String(record.title ?? ""),
    status: parseStudioStatus(record.status),
    telegramMessageId: Number(record.telegram_message_id ?? 0),
    error: String(record.error ?? ""),
    publishedAt: String(record.published_at ?? ""),
    createdAt: String(record.created_date ?? ""),
    mediaKind: String(record.media_kind ?? "text"),
    fileId: String(record.file_id ?? ""),
  };
}

export class StudioRepository {
  constructor(private readonly client: StudioClient) {}

  async createDraft(input: { actorId: number; body: string; destChatId: number; title?: string; mediaKind?: string; fileId?: string }): Promise<StudioPost | null> {
    try {
      const row = await this.client.create({
        actor_id: input.actorId,
        body: input.body.slice(0, 4096),
        dest_chat_id: input.destChatId,
        title: (input.title ?? "").slice(0, 120),
        status: "DRAFT",
        media_kind: input.mediaKind ?? "text",
        file_id: (input.fileId ?? "").slice(0, 200),
      });
      return mapPost(row);
    } catch {
      return null;
    }
  }

  async get(id: string): Promise<StudioPost | null> {
    try {
      const page = await this.client.filter({ id }, { limit: 1 });
      const row = (page.items ?? [])[0];
      return row ? mapPost(row) : null;
    } catch {
      return null;
    }
  }

  async setStatus(
    id: string,
    status: StudioStatus,
    extra: { telegramMessageId?: number; error?: string } = {},
  ): Promise<boolean> {
    try {
      await this.client.update(id, {
        status,
        ...(extra.telegramMessageId !== undefined ? { telegram_message_id: extra.telegramMessageId } : {}),
        ...(extra.error !== undefined ? { error: extra.error.slice(0, 300) } : {}),
        ...(status === "PUBLISHED" ? { published_at: new Date().toISOString() } : {}),
      });
      return true;
    } catch {
      return false;
    }
  }

  async recent(actorId: number, limit = 5): Promise<StudioPost[]> {
    try {
      const page = await this.client.filter({ actor_id: actorId }, { limit, sort: "-created_date" });
      return (page.items ?? []).map(mapPost);
    } catch {
      return [];
    }
  }
}
