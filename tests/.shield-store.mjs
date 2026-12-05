// src/lib/shield-store.ts
var LEVELS = ["NORMAL", "ELEVATED", "CRITICAL", "CUSTOM"];
function isShieldLevel(value) {
  return typeof value === "string" && LEVELS.includes(value);
}
function parseLevel(value) {
  return isShieldLevel(value) ? value : "NORMAL";
}
function mapShield(record) {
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
    recoveryStatus: String(record.recovery_status ?? "")
  };
}
function transitionShield(current, input, now = Date.now()) {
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
    expiresAt: ttl > 0 ? new Date(now + ttl * 6e4).toISOString() : "",
    recoveryStatus: input.level === "NORMAL" ? "reset" : "armed"
  };
}
function isExpired(record, now = Date.now()) {
  if (!record.expiresAt) return false;
  const at = Date.parse(record.expiresAt);
  return Number.isFinite(at) && at <= now;
}
function effectiveLevel(record, now = Date.now()) {
  if (!record) return "NORMAL";
  if (isExpired(record, now)) return "NORMAL";
  return record.level;
}
var ShieldStore = class {
  constructor(client) {
    this.client = client;
  }
  async get(chatId) {
    try {
      const page = await this.client.filter({ chat_id: chatId }, { limit: 1, sort: "-updated_date" });
      const row = (page.items ?? [])[0];
      return row ? mapShield(row) : null;
    } catch {
      return null;
    }
  }
  /** One row per chat: update in place when it exists, otherwise create. */
  async apply(record) {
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
      updated_at: (/* @__PURE__ */ new Date()).toISOString()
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
  async verify(chatId, level) {
    const stored = await this.get(chatId);
    return stored?.level === level;
  }
};
export {
  ShieldStore,
  effectiveLevel,
  isExpired,
  isShieldLevel,
  mapShield,
  parseLevel,
  transitionShield
};
