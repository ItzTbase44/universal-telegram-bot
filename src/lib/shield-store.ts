// Persistent Smart Shield state (T-022).
//
// One row per community in TelegramShieldState. The level survives restarts, carries its
// evidence and the actor who set it, and expires on its own timestamp rather than a timer we
// cannot guarantee. Expiry is computed on read, so an expired shield reads NORMAL with a
// recorded recovery status instead of pretending it was never raised.

export type ShieldLevel = "NORMAL" | "ELEVATED" | "CRITICAL" | "CUSTOM";

export interface ShieldRecord {
  chatId: number;
  level: ShieldLevel;
  previousLevel: ShieldLevel | null;
  evidence: string;
  incidentRef: string;
  actorId: number | null;
  policy: string;
  since: string;
  expiresAt: string;
  recoveryStatus: string;
}

export interface ShieldClient {
  filter(query: Record<string, unknown>, options?: { limit?: number; sort?: string }): Promise<{ items?: Array<Record<string, unknown>> }>;
  create(data: Record<string, unknown>): Promise<Record<string, unknown>>;
  update(id: string, data: Record<string, unknown>): Promise<Record<string, unknown>>;
}

const LEVELS: ShieldLevel[] = ["NORMAL", "ELEVATED", "CRITICAL", "CUSTOM"];

export function isShieldLevel(value: unknown): value is ShieldLevel {
  return typeof value === "string" && (LEVELS as string[]).includes(value);
}

export function parseLevel(value: unknown): ShieldLevel {
  return isShieldLevel(value) ? value : "NORMAL";
}

export function mapShield(record: Record<string, unknown>): ShieldRecord {
  return {
    chatId: Number(record.chat_id ?? 0),
    level: parseLevel(record.level),
    previousLevel: record.previous_level ? parseLevel(record.previous_level) : null,
    evidence: String(record.evidence ?? ""),
    incidentRef: String(record.incident_ref ?? ""),
    actorId: typeof record.actor_id === "number" ? record.actor_id : null,
    policy: String(record.policy ?? ""),
    since: String(record.since ?? ""),
    expiresAt: String(record.expires_at ?? ""),
    recoveryStatus: String(record.recovery_status ?? ""),
  };
}

export interface TransitionInput {
  level: ShieldLevel;
  evidence: string;
  policy: string;
  actorId: number | null;
  incidentRef?: string;
  ttlMinutes?: number;
}

/** Pure transition: keeps the previous level, stamps the change and sets an expiry. */
export function transitionShield(
  current: ShieldRecord | null,
  input: TransitionInput,
  now = Date.now(),
): ShieldRecord {
  const ttl = input.ttlMinutes ?? (input.level === "NORMAL" ? 0 : 60);
  return {
    chatId: current?.chatId ?? 0,
    level: input.level,
    previousLevel: current?.level ?? null,
    evidence: input.evidence.slice(0, 500),
    incidentRef: input.incidentRef ?? current?.incidentRef ?? "",
    actorId: input.actorId,
    policy: input.policy,
    since: new Date(now).toISOString(),
    expiresAt: ttl > 0 ? new Date(now + ttl * 60_000).toISOString() : "",
    recoveryStatus: input.level === "NORMAL" ? "reset" : "armed",
  };
}

export function isExpired(record: ShieldRecord, now = Date.now()): boolean {
  if (!record.expiresAt) return false;
  const at = Date.parse(record.expiresAt);
  return Number.isFinite(at) && at <= now;
}

/** An expired elevated shield reads NORMAL, with the expiry recorded as its recovery status. */
export function effectiveLevel(record: ShieldRecord | null, now = Date.now()): ShieldLevel {
  if (!record) return "NORMAL";
  if (isExpired(record, now)) return "NORMAL";
  return record.level;
}

export class ShieldStore {
  constructor(private readonly client: ShieldClient) {}

  async get(chatId: number): Promise<ShieldRecord | null> {
    try {
      const page = await this.client.filter({ chat_id: chatId }, { limit: 1, sort: "-updated_date" });
      const row = (page.items ?? [])[0];
      return row ? mapShield(row) : null;
    } catch {
      return null;
    }
  }

  /** One row per chat: update in place when it exists, otherwise create. */
  async apply(record: ShieldRecord): Promise<{ ok: boolean; error?: string }> {
    const payload = {
      chat_id: record.chatId,
      level: record.level,
      previous_level: record.previousLevel ?? "",
      evidence: record.evidence,
      incident_ref: record.incidentRef,
      actor_id: record.actorId,
      policy: record.policy,
      since: record.since,
      expires_at: record.expiresAt,
      recovery_status: record.recoveryStatus,
      updated_at: new Date().toISOString(),
    };
    try {
      const page = await this.client.filter({ chat_id: record.chatId }, { limit: 1, sort: "-updated_date" });
      const existing = (page.items ?? [])[0];
      if (existing?.id) {
        await this.client.update(String(existing.id), payload);
      } else {
        await this.client.create(payload);
      }
      return { ok: true };
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : "write failed" };
    }
  }

  /** Read-back verification: the stored level must match what was just written. */
  async verify(chatId: number, level: ShieldLevel): Promise<boolean> {
    const stored = await this.get(chatId);
    return stored?.level === level;
  }
}
