// Moderation history and the idempotency guard.
//
// The log is the record of what was attempted, including refusals and dry runs. It is
// also how a repeated action is detected: the idempotency key is looked up before any
// Telegram call, so a retried update cannot moderate someone twice.

export interface ModerationEvent {
  chatId: number;
  actorId: number;
  targetId: number;
  action: string;
  outcome: "allowed" | "dry" | "denied" | "error";
  reason: string;
  durationMinutes: number;
  expiresAt: string;
  updateId: number;
  idempotencyKey: string;
  telegramOk: boolean;
  telegramError: string;
  at: string;
}

export interface ModerationLogClient {
  filter(
    query: Record<string, unknown>,
    options?: { limit?: number; sort?: string },
  ): Promise<{ items?: Array<Record<string, unknown>> }>;
  create(data: Record<string, unknown>): Promise<Record<string, unknown>>;
}

function toEvent(record: Record<string, unknown>): ModerationEvent {
  return {
    chatId: Number(record.chat_id ?? 0),
    actorId: Number(record.actor_id ?? 0),
    targetId: Number(record.target_id ?? 0),
    action: String(record.action ?? ""),
    outcome: String(record.outcome ?? "error") as ModerationEvent["outcome"],
    reason: String(record.reason ?? ""),
    durationMinutes: Number(record.duration_minutes ?? 0),
    expiresAt: String(record.expires_at ?? ""),
    updateId: Number(record.update_id ?? 0),
    idempotencyKey: String(record.idempotency_key ?? ""),
    telegramOk: record.telegram_ok === true,
    telegramError: String(record.telegram_error ?? ""),
    at: String(record.at ?? ""),
  };
}

export class ModerationLogRepository {
  constructor(private readonly client: ModerationLogClient) {}

  async record(event: ModerationEvent): Promise<string | null> {
    try {
      const created = await this.client.create({
        chat_id: event.chatId,
        actor_id: event.actorId,
        target_id: event.targetId,
        action: event.action,
        outcome: event.outcome,
        reason: event.reason.slice(0, 200),
        duration_minutes: event.durationMinutes,
        expires_at: event.expiresAt,
        update_id: event.updateId,
        idempotency_key: event.idempotencyKey,
        telegram_ok: event.telegramOk,
        telegram_error: event.telegramError.slice(0, 160),
        at: event.at,
      });
      const id = String(created.id ?? "");
      return id.length > 0 ? id : null;
    } catch {
      return null;
    }
  }

  /** True when this exact action was already executed successfully. */
  async alreadyDone(key: string): Promise<boolean> {
    if (key.length === 0) return false;
    try {
      const page = await this.client.filter(
        { idempotency_key: key, outcome: "allowed" },
        { limit: 1 },
      );
      return (page.items ?? []).length > 0;
    } catch {
      // Fail closed: if the check cannot run, callers treat it as already done.
      return true;
    }
  }

  async recent(chatId: number, limit = 10): Promise<ModerationEvent[]> {
    try {
      const page = await this.client.filter({ chat_id: chatId }, { limit, sort: "-at" });
      return (page.items ?? []).map(toEvent).filter((event) => event.action.length > 0);
    } catch {
      return [];
    }
  }
}
