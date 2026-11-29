// Forward delivery log and the duplicate gate.
//
// There is no unique constraint on the platform, so this is a read before write. The
// durable update claim already stops a replayed update; this stops the same source
// message being delivered twice on the same route.

export type ForwardStatus = "sent" | "failed" | "uncertain" | "skipped";

export interface ForwardEvent {
  routeId: string;
  dedupeKey: string;
  sourceChatId: number;
  sourceMessageId: number;
  destChatId: number;
  status: ForwardStatus;
  attempts: number;
  telegramMessageId: number;
  error: string;
}

export interface ForwardEventClient {
  filter(
    query: Record<string, unknown>,
    options?: { limit?: number; sort?: string },
  ): Promise<{ items?: Array<Record<string, unknown>>; has_more?: boolean }>;
  create(data: Record<string, unknown>): Promise<Record<string, unknown>>;
}

export class ForwardEventRepository {
  constructor(private readonly client: ForwardEventClient) {}

  /** Fails closed: an unreadable store is treated as already delivered. */
  async alreadyHandled(key: string): Promise<boolean> {
    try {
      const page = await this.client.filter({ dedupe_key: key }, { limit: 1 });
      return (page.items ?? []).length > 0;
    } catch {
      return true;
    }
  }

  async record(event: ForwardEvent): Promise<boolean> {
    try {
      await this.client.create({
        route_id: event.routeId,
        dedupe_key: event.dedupeKey,
        source_chat_id: event.sourceChatId,
        source_message_id: event.sourceMessageId,
        dest_chat_id: event.destChatId,
        status: event.status,
        attempts: event.attempts,
        telegram_message_id: event.telegramMessageId,
        error: event.error.slice(0, 160),
        at: new Date().toISOString(),
        expires_at: new Date(Date.now() + 60 * 24 * 60 * 60 * 1000).toISOString(),
      });
      return true;
    } catch {
      return false;
    }
  }

  async recent(routeId: string, limit = 5): Promise<Array<Record<string, unknown>>> {
    try {
      const page = await this.client.filter({ route_id: routeId }, { limit, sort: "-at" });
      return page.items ?? [];
    } catch {
      return [];
    }
  }

  async count(routeId: string, cap = 200): Promise<{ value: number; exact: boolean }> {
    try {
      const page = await this.client.filter({ route_id: routeId }, { limit: cap });
      const items = page.items ?? [];
      return { value: items.length, exact: page.has_more !== true && items.length < cap };
    } catch {
      return { value: 0, exact: false };
    }
  }
}
