// Durable, at-most-once update claiming.
//
// Platform facts, each established by probe rather than assumed:
//   - No uniqueness constraint: parallel creates with one update_id all persist.
//   - Client-supplied record ids are ignored, so an insert cannot act as a key.
//   - A conditional bulk update IS atomic: of 10 parallel conditional updates on one
//     record, exactly one reported updated:1.
//   - entity_update_bulk is capped at 25 calls per 60s per caller identity, shared
//     across every function and instance of this app.
//
// Design: the fast path creates the claim already in "processing" state, so any later
// duplicate sees a live claim and is rejected by a read alone. A bulk compare-and-set
// is used only to recover a stale claim (expired lease or legacy pending record).
//
// Why only one request can conclude it is alone: a request always observes its own
// create before its own re-read. If A's re-read happens before B's create lands, then
// B's re-read necessarily happens after A's create, so B sees two records and loses.
// Both requests cannot read before either create, because that needs each create to
// follow its own read while also preceding the other's read, which is a cycle.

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
    let bulkUsed = 0;

    try {
      let records = await this.list(request.updateId);

      if (records.some(isTerminal)) {
        return this.duplicate(String(records[0]?.id ?? ""), 0, "already_terminal", bulkUsed);
      }
      if (records.some((r) => isLive(r, now))) {
        const live = records.filter((r) => isLive(r, now));
        return this.duplicate(String(canonicalOf(live)?.id ?? ""), live.length, "live_claim_held", bulkUsed);
      }

      // Fast path: nothing owns this update, so insert the claim already processing.
      let myId = "";
      if (records.length === 0) {
        const created = await this.client.create({
          update_id: request.updateId,
          state: "processing",
          claim_token: request.claimToken,
          claimed_at: claimedAt,
          attempts: 1,
          expires_at: expiresAt,
          ...audit,
        });
        myId = String(created?.id ?? "");
        records = await this.list(request.updateId);
      }

      if (records.some(isTerminal)) {
        return this.duplicate(myId || null, 0, "already_terminal", bulkUsed);
      }

      const live = records.filter((r) => isLive(r, now));
      const canonical = canonicalOf(live.length > 0 ? live : records);
      if (!canonical) {
        return { outcome: "unavailable", recordId: null, attempts: 0, reason: "no_canonical", bulkUsed };
      }

      const canonicalId = String(canonical.id ?? "");

      // I am the canonical claim. No other request can reach this conclusion.
      if (myId !== "" && canonicalId === myId) {
        return { outcome: "claimed", recordId: myId, attempts: 1, bulkUsed };
      }

      // Someone else owns a live claim: rejected by a read, no bulk call spent.
      if (isLive(canonical, now)) {
        return this.duplicate(canonicalId, Number(canonical.attempts ?? 0), "live_claim_held", bulkUsed);
      }

      // Stale claim (expired lease or legacy pending): recover it atomically.
      bulkUsed = 1;
      const expectedToken = canonical.claim_token ?? null;
      const cas = await this.client.updateMany(
        { id: canonicalId, claim_token: expectedToken },
        {
          $set: {
            state: "processing",
            claim_token: request.claimToken,
            claimed_at: claimedAt,
            attempts: Number(canonical.attempts ?? 0) + 1,
            expires_at: expiresAt,
            ...audit,
          },
        },
      );

      if ((cas.updated ?? 0) !== 1) {
        return this.duplicate(canonicalId, Number(canonical.attempts ?? 0), "cas_lost", bulkUsed);
      }

      const after = await this.list(request.updateId);
      const mine = after.find((r) => String(r.id ?? "") === canonicalId);
      if (!mine || mine.claim_token !== request.claimToken) {
        return this.duplicate(canonicalId, Number(canonical.attempts ?? 0), "cas_unconfirmed", bulkUsed);
      }

      return {
        outcome: "claimed",
        recordId: canonicalId,
        attempts: Number(canonical.attempts ?? 0) + 1,
        bulkUsed,
      };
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
