// Channel post events.
//
// Duplicate protection has two layers: the durable update claim already guarantees one
// execution per update_id, and this store refuses to record the same post twice by
// checking chat, message and kind before writing.

export interface PostEvent {
  chatId: number;
  messageId: number;
  kind: "post" | "edited";
  postType: string;
  hasCaption: boolean;
  textLength: number;
}

export interface PostStoreClient {
  filter(
    query: Record<string, unknown>,
    options?: { limit?: number; sort?: string },
  ): Promise<{ items?: Array<Record<string, unknown>>; has_more?: boolean }>;
  create(data: Record<string, unknown>): Promise<Record<string, unknown>>;
}

export class ChannelPostRepository {
  constructor(private readonly client: PostStoreClient) {}

  async alreadyRecorded(chatId: number, messageId: number, kind: "post" | "edited"): Promise<boolean> {
    try {
      const page = await this.client.filter(
        { chat_id: chatId, message_id: messageId, kind },
        { limit: 1 },
      );
      return (page.items ?? []).length > 0;
    } catch {
      // Fail closed: an unreadable store means we do not record a possible duplicate.
      return true;
    }
  }

  async record(event: PostEvent): Promise<boolean> {
    try {
      await this.client.create({
        chat_id: event.chatId,
        message_id: event.messageId,
        kind: event.kind,
        post_type: event.postType,
        has_caption: event.hasCaption,
        text_length: event.textLength,
        at: new Date().toISOString(),
        expires_at: new Date(Date.now() + 90 * 24 * 60 * 60 * 1000).toISOString(),
      });
      return true;
    } catch {
      return false;
    }
  }

  async recent(chatId: number, limit = 10): Promise<PostEvent[]> {
    try {
      const page = await this.client.filter({ chat_id: chatId }, { limit, sort: "-at" });
      return (page.items ?? []).map((record) => ({
        chatId: Number(record.chat_id ?? 0),
        messageId: Number(record.message_id ?? 0),
        kind: String(record.kind ?? "post") === "edited" ? "edited" : "post",
        postType: String(record.post_type ?? "other"),
        hasCaption: record.has_caption === true,
        textLength: Number(record.text_length ?? 0),
      }));
    } catch {
      return [];
    }
  }

  async count(chatId: number, cap = 200): Promise<{ value: number; exact: boolean }> {
    try {
      const page = await this.client.filter({ chat_id: chatId }, { limit: cap });
      const items = page.items ?? [];
      return { value: items.length, exact: page.has_more !== true && items.length < cap };
    } catch {
      return { value: 0, exact: false };
    }
  }
}
