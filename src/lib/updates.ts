// Durable, at-most-once update claiming.
//
// Platform facts, each established by probe rather than assumed:
//   - No uniqueness constraint: parallel creates with one update_id all persist.
//   - Client-supplied record ids are ignored, so an insert cannot act as a key.
//   - A conditional bulk update IS atomic, but entity_update_bulk is capped at 25
//     calls per 60s per caller identity, and entity_list at 70, so the claim path
//     must not spend a bulk call and must spend as few lists as possible.
//
// Design (create-first, one list per update): insert the claim already in "processing"
// state, then read the update's rows once. The read always includes the row this
// request just inserted, so two simultaneous inserts are both visible to both reads,
// and the deterministic canonical order (earliest created_date, then id) picks one
// winner. A duplicate of a finished update loses on the terminal check before any
// handler runs. The bulk compare-and-set is gone: with a fresh row in hand the stale
// recovery path can no longer be reached, which also frees the whole bulk budget.

export type ClaimOutcome = "claimed" | "duplicate" | "unavailable";

export interface ClaimRequest {
  updateId: number;
  claimToken: string;
  chatId: number | null;
  chatType: string | null;
  updateKind: string | null;
  command: string | null;
  actorId: number | null;
}

export interface ClaimResult {
  outcome: ClaimOutcome;
  recordId: string | null;
  attempts: number;
  reason?: string;
  bulkUsed: number;
}

export interface EntityClient {
  create(data: Record<string, unknown>): Promise<Record<string, unknown>>;
  filter(
    query: Record<string, unknown>,
    options?: { limit?: number },
  ): Promise<{ items?: Array<Record<string, unknown>> }>;
  update(id: string, data: Record<string, unknown>): Promise<unknown>;
  updateMany(
    query: Record<string, unknown>,
    update: Record<string, unknown>,
  ): Promise<{ updated?: number }>;
}

export const LEASE_MS = 120_000;
export const RETENTION_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_RECORDS = 20;

const TERMINAL = new Set(["done", "failed"]);

export function isTerminal(record: Record<string, unknown>): boolean {
  return TERMINAL.has(String(record.state ?? ""));
}

/** A claim is live while it is processing and inside its lease. */
export function isLive(record: Record<string, unknown>, now: number): boolean {
  if (String(record.state ?? "") !== "processing") return false;
  const claimedAt = Date.parse(String(record.claimed_at ?? ""));
  if (Number.isNaN(claimedAt)) return false;
  return now - claimedAt < LEASE_MS;
}

/** Deterministic winner among records, so every instance agrees on the same one. */
export function canonicalOf(
  records: Array<Record<string, unknown>>,
): Record<string, unknown> | null {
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

export class UpdateClaimStore {
  constructor(private readonly client: EntityClient) {}

  private async list(updateId: number): Promise<Array<Record<string, unknown>>> {
    const page = await this.client.filter({ update_id: updateId }, { limit: MAX_RECORDS });
    return Array.isArray(page?.items) ? page.items : [];
  }

  private duplicate(
    recordId: string | null,
    attempts: number,
    reason: string,
    bulkUsed: number,
  ): ClaimResult {
    return { outcome: "duplicate", recordId, attempts, reason, bulkUsed };
  }

  async claim(request: ClaimRequest): Promise<ClaimResult> {
    const now = Date.now();
    const claimedAt = new Date(now).toISOString();
    const expiresAt = new Date(now + RETENTION_MS).toISOString();
    const audit = {
      chat_id: request.chatId,
      chat_type: request.chatType,
      update_kind: request.updateKind,
      command: request.command,
      actor_id: request.actorId,
    };
    const bulkUsed = 0;

    try {
      // Create first, then read once.
      //
      // The previous shape read before inserting, so every genuinely new update spent
      // two entity_list calls (the pre-read and the confirmation) against a budget of
      // 70 per minute, which capped the whole bot at about 35 updates a minute before
      // any handler work. Inserting first costs one list per update instead.
      //
      // Safety is unchanged: a request always sees its own insert in the read that
      // follows, so two simultaneous inserts are both visible to both reads, and the
      // deterministic canonical order decides a single winner. A duplicate of an
      // already finished update still loses on the terminal check before anything runs.
      const created = await this.client.create({
        update_id: request.updateId,
        state: "processing",
        claim_token: request.claimToken,
        claimed_at: claimedAt,
        attempts: 1,
        expires_at: expiresAt,
        ...audit,
      });
      const createdId = String(created?.id ?? "");

      const records = await this.list(request.updateId);

      if (records.some(isTerminal)) {
        return this.duplicate(createdId || null, 0, "already_terminal", bulkUsed);
      }

      // Identify this request's own row by token, because a create response without an
      // id must never be mistaken for a lost race.
      const mine = records.find((r) => String(r.claim_token ?? "") === request.claimToken);
      if (!mine) {
        return {
          outcome: "unavailable",
          recordId: createdId || null,
          attempts: 0,
          reason: "claim_not_visible",
          bulkUsed,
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

      // A stale row outranks a fresh insert only if it sorts earlier, which cannot
      // happen for a row this request just created. Treated as a lost race.
      return this.duplicate(canonicalId, Number(canonical?.attempts ?? 0), "stale_claim_held", bulkUsed);
    } catch (error) {
      return {
        outcome: "unavailable",
        recordId: null,
        attempts: 0,
        reason: String(error),
        bulkUsed,
      };
    }
  }

  /** Bookkeeping uses a single-record update, which is not rate limited like bulk. */
  async finish(
    recordId: string,
    state: "done" | "failed",
    error?: string,
  ): Promise<void> {
    if (!recordId) return;
    try {
      await this.client.update(recordId, {
        state,
        finished_at: new Date().toISOString(),
        error: error ? error.slice(0, 200) : null,
      });
    } catch {
      // Bookkeeping must never turn a handled update into a failure response.
    }
  }

  /** Hand a claim back so a Telegram retry can take it immediately. */
  async release(recordId: string): Promise<void> {
    if (!recordId) return;
    try {
      await this.client.update(recordId, {
        state: "released",
        claimed_at: null,
        finished_at: new Date().toISOString(),
        error: "released_for_retry",
      });
    } catch {
      // Ignore: the lease expiry is the backstop.
    }
  }
}
