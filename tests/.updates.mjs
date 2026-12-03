// src/lib/updates.ts
var LEASE_MS = 12e4;
var RETENTION_MS = 7 * 24 * 60 * 60 * 1e3;
var MAX_RECORDS = 20;
var TERMINAL = /* @__PURE__ */ new Set(["done", "failed"]);
function isTerminal(record) {
  return TERMINAL.has(String(record.state ?? ""));
}
function isLive(record, now) {
  if (String(record.state ?? "") !== "processing") return false;
  const claimedAt = Date.parse(String(record.claimed_at ?? ""));
  if (Number.isNaN(claimedAt)) return false;
  return now - claimedAt < LEASE_MS;
}
function canonicalOf(records) {
  if (records.length === 0) return null;
  const sorted = [...records].sort((a, b) => {
    const ca = String(a.created_date ?? "");
    const cb = String(b.created_date ?? "");
    if (ca !== cb) return ca < cb ? -1 : 1;
    const ia = String(a.id ?? "");
    const ib = String(b.id ?? "");
    return ia < ib ? -1 : 1;
  });
  return sorted[0] ?? null;
}
var UpdateClaimStore = class {
  constructor(client) {
    this.client = client;
  }
  async list(updateId) {
    const page = await this.client.filter({ update_id: updateId }, { limit: MAX_RECORDS });
    return Array.isArray(page?.items) ? page.items : [];
  }
  duplicate(recordId, attempts, reason, bulkUsed) {
    return { outcome: "duplicate", recordId, attempts, reason, bulkUsed };
  }
  async claim(request) {
    const now = Date.now();
    const claimedAt = new Date(now).toISOString();
    const expiresAt = new Date(now + RETENTION_MS).toISOString();
    const audit = {
      chat_id: request.chatId,
      chat_type: request.chatType,
      update_kind: request.updateKind,
      command: request.command,
      actor_id: request.actorId
    };
    const bulkUsed = 0;
    try {
      const created = await this.client.create({
        update_id: request.updateId,
        state: "processing",
        claim_token: request.claimToken,
        claimed_at: claimedAt,
        attempts: 1,
        expires_at: expiresAt,
        ...audit
      });
      const createdId = String(created?.id ?? "");
      const records = await this.list(request.updateId);
      if (records.some(isTerminal)) {
        return this.duplicate(createdId || null, 0, "already_terminal", bulkUsed);
      }
      const mine = records.find((r) => String(r.claim_token ?? "") === request.claimToken);
      if (!mine) {
        return {
          outcome: "unavailable",
          recordId: createdId || null,
          attempts: 0,
          reason: "claim_not_visible",
          bulkUsed
        };
      }
      const mineId = String(mine.id ?? createdId);
      const live = records.filter((r) => isLive(r, now));
      const canonical = canonicalOf(live.length > 0 ? live : records);
      const canonicalId = String(canonical?.id ?? "");
      if (canonicalId === mineId) {
        return { outcome: "claimed", recordId: mineId, attempts: 1, bulkUsed };
      }
      if (canonical && isLive(canonical, now)) {
        return this.duplicate(canonicalId, Number(canonical.attempts ?? 0), "live_claim_held", bulkUsed);
      }
      return this.duplicate(canonicalId, Number(canonical?.attempts ?? 0), "stale_claim_held", bulkUsed);
    } catch (error) {
      return {
        outcome: "unavailable",
        recordId: null,
        attempts: 0,
        reason: String(error),
        bulkUsed
      };
    }
  }
  /** Bookkeeping uses a single-record update, which is not rate limited like bulk. */
  async finish(recordId, state, error) {
    if (!recordId) return;
    try {
      await this.client.update(recordId, {
        state,
        finished_at: (/* @__PURE__ */ new Date()).toISOString(),
        error: error ? error.slice(0, 200) : null
      });
    } catch {
    }
  }
  /** Hand a claim back so a Telegram retry can take it immediately. */
  async release(recordId) {
    if (!recordId) return;
    try {
      await this.client.update(recordId, {
        state: "released",
        claimed_at: null,
        finished_at: (/* @__PURE__ */ new Date()).toISOString(),
        error: "released_for_retry"
      });
    } catch {
    }
  }
};
export {
  LEASE_MS,
  RETENTION_MS,
  UpdateClaimStore,
  canonicalOf,
  isLive,
  isTerminal
};
