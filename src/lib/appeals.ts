// Appeal records. A member asks; an administrator decides.

export interface Appeal {
  id: string;
  chatId: number;
  userId: number;
  reason: string;
  status: "pending" | "accepted" | "rejected";
  createdAt: string;
}

export interface AppealStoreClient {
  filter(
    query: Record<string, unknown>,
    options?: { limit?: number; sort?: string },
  ): Promise<{ items?: Array<Record<string, unknown>> }>;
  create(data: Record<string, unknown>): Promise<Record<string, unknown>>;
  update(id: string, data: Record<string, unknown>): Promise<unknown>;
}

function toAppeal(record: Record<string, unknown>): Appeal {
  const status = String(record.status ?? "pending");
  return {
    id: String(record.id ?? ""),
    chatId: Number(record.chat_id ?? 0),
    userId: Number(record.user_id ?? 0),
    reason: String(record.reason ?? ""),
    status: status === "accepted" || status === "rejected" ? status : "pending",
    createdAt: String(record.created_at ?? ""),
  };
}

export class AppealRepository {
  constructor(private readonly client: AppealStoreClient) {}

  async create(entry: { chatId: number; userId: number; messageId: number; reason: string }): Promise<boolean> {
    try {
      await this.client.create({
        chat_id: entry.chatId,
        user_id: entry.userId,
        message_id: entry.messageId,
        reason: entry.reason.slice(0, 400),
        status: "pending",
        created_at: new Date().toISOString(),
      });
      return true;
    } catch {
      return false;
    }
  }

  async pending(chatId: number, limit = 10): Promise<Appeal[]> {
    try {
      const page = await this.client.filter({ chat_id: chatId, status: "pending" }, { limit, sort: "-created_at" });
      return (page.items ?? []).map(toAppeal).filter((appeal) => appeal.id.length > 0);
    } catch {
      return [];
    }
  }

  async decide(id: string, status: "accepted" | "rejected", by: number): Promise<boolean> {
    try {
      await this.client.update(id, { status, decided_by: by, decided_at: new Date().toISOString() });
      return true;
    } catch {
      return false;
    }
  }
}
