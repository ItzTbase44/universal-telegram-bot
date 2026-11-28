// Welcome and goodbye delivery log.
//
// `sent` is recorded only when Telegram confirmed the message. `skipped` and `failed`
// are separate so a disabled feature is never mistaken for a delivery failure.

export interface WelcomeEvent {
  chatId: number;
  userId: number;
  kind: "welcome" | "goodbye";
  status: "sent" | "failed" | "skipped";
  messageId: number;
  error: string;
}

export interface WelcomeEventClient {
  create(data: Record<string, unknown>): Promise<Record<string, unknown>>;
}

export class WelcomeEventRepository {
  constructor(private readonly client: WelcomeEventClient) {}

  async record(event: WelcomeEvent): Promise<void> {
    try {
      await this.client.create({
        chat_id: event.chatId,
        user_id: event.userId,
        kind: event.kind,
        status: event.status,
        message_id: event.messageId,
        error: event.error.slice(0, 160),
        at: new Date().toISOString(),
        expires_at: new Date(Date.now() + 90 * 24 * 60 * 60 * 1000).toISOString(),
      });
    } catch {
      // Logging must never break the welcome itself.
    }
  }
}
