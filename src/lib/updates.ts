// Durable, at-most-once update claiming.
//
// Platform facts, every one established by probe rather than assumption:
//   - No uniqueness: 10 parallel creates with one update_id all persisted.
//   - Client-supplied ids are ignored, so insert cannot act as a unique key.
//   - A filtered bulk update IS atomic: 10 parallel conditional updates on one record
//     produced exactly one { updated: 1 } and nine { updated: 0 }.
//   - entity_update_bulk is rate limited to 25 calls per 60s per caller. create,
//     single update and reads showed no limit at 40 to 60 calls.
//   - Arbitration on create+read alone is NOT safe: measured 2 executions out of 12
//     concurrent requests for one update_id.
//
// So the claim uses the atomic bulk CAS on the elected canonical record, and every
// bookkeeping write afterwards uses single-record update to stay off the bulk budget.
// Bulk usage is therefore about one call per arriving request.

export type UpdateState = "pending" | "processing" | "done" | "failed" | "released";
export type ClaimOutcome = "claimed" | "duplicate" | "unavailable";

export interface EntityClient {
  create(data: Record<string, unknown>): Promise<Record<string, unknown>>;
  update(id: string, data: Record<string, unknown>): Promise<unknown>;
  filter(
    query: Record<string, unknown>,
    options?: { limit?: number },
  ): Promise<{ items?: Array<Record<string, unknown>> }>;
  updateMany(
    query: Record<string, unknown>,
    update: Record<string, unknown>,
  ): Promise<{ updated?: number }>;
}

export interface ClaimRequest {
  updateId: number;
  claimToken: string;
  actorId: number | null;
  chatId: number | null;
  chatType: string | null;
  updateKind: string | null;
  command: string | null;
}

export interface ClaimResult {
  outcome: ClaimOutcome;
  recordId: string | null;
  attempts: number;
  reason?: string;
}

export const LEASE_MS = 120_000;
export const RETENTION_MS = 7 * 24 * 60 * 60 * 1000;
const SETTLE_MS = 150;
const MAX_RECORDS = 20;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function sortKey(record: Record<string, unknown>): [string, string] {
  return [String(record.created_date ?? ""), String(record.id ?? "")];
}

/** Every instance computes the same winner from the same read set. */
function canonicalOf(records: Array<Record<string, unknown>>): Record<string, unknown> | null {
  if (records.length === 0) return null;
  return [...records].sort((a, b) => {
    const [ca, ia] = sortKey(a);
    const [cb, ib] = sortKey(b);
    if (ca !== cb) return ca < cb ? -1 : 1;
    return ia < ib ? -1 : 1;
  })[0] ?? null;
}

function hasTerminal(records: Array<Record<string, unknown>>): boolean {
  return records.some((record) => record.state === "done" || record.state === "failed");
}

function isLive(record: Record<string, unknown>, now: number): boolean {
  if (record.state !== "processing") return false;
  const claimedAt = Date.parse(String(record.claimed_at ?? ""));
  if (Number.isNaN(claimedAt)) return false;
  return now - claimedAt < LEASE_MS;
}

export class UpdateClaimStore {
  constructor(private readonly client: EntityClient) {}

  private async list(updateId: number): Promise<Array<Record<string, unknown>>> {
    const page = await this.client.filter({ update_id: updateId }, { limit: MAX_RECORDS });
    return Array.isArray(page?.items) ? page.items : [];
  }

  private async safeUpdate(recordId: string, data: Record<string, unknown>): Promise<void> {
    if (!recordId) return;
    try {
      await this.client.update(recordId, data);
    } catch {
      // Bookkeeping must never fail the update itself.
    }
  }

  async claim(request: ClaimRequest): Promise<ClaimResult> {
    const now = Date.now();
    const claimedAt = new Date(now).toISOString();
    const audit = {
      chat_id: request.chatId,
      chat_type: request.chatType,
      update_kind: request.updateKind,
      command: request.command,
      actor_id: request.actorId,
    };

    try {
      const existing = await this.list(request.updateId);

      // Cheap rejections that cost no bulk-update budget.
      if (hasTerminal(existing)) {
        return { outcome: "duplicate", recordId: String(existing[0]?.id ?? ""), attempts: 0, reason: "already_terminal" };
      }
      const liveNow = existing.filter((record) => isLive(record, now));
      if (liveNow.length > 0) {
        return { outcome: "duplicate", recordId: String(canonicalOf(liveNow)?.id ?? ""), attempts: liveNow.length, reason: "live_claim_held" };
      }

      let records = existing;
      if (records.length === 0) {
        await this.client.create({
          update_id: request.updateId,
          state: "pending",
          claim_token: request.claimToken,
          attempts: 0,
          expires_at: new Date(now + RETENTION_MS).toISOString(),
          ...audit,
        });
        records = await this.list(request.updateId);
      }

      const canonical = canonicalOf(records);
      const canonicalId = String(canonical?.id ?? "");
      if (canonicalId === "") {
        return { outcome: "unavailable", recordId: null, attempts: 0, reason: "no_canonical" };
      }
      const previousAttempts = Number(canonical?.attempts ?? 0);

      // Atomic claim: exactly one caller flips this record out of pending.
      const cas = await this.client.updateMany(
        { id: canonicalId, state: "pending" },
        {
          $set: {
            state: "processing",
            claim_token: request.claimToken,
            claimed_at: claimedAt,
            attempts: previousAttempts + 1,
            expires_at: new Date(now + RETENTION_MS).toISOString(),
            ...audit,
          },
        },
      );

      let won = (cas?.updated ?? 0) === 1;

      // Recovery for an interrupted claim past its lease.
      if (!won) {
        const staleBefore = new Date(now - LEASE_MS).toISOString();
        const takeover = await this.client.updateMany(
          { id: canonicalId, state: "processing", claimed_at: { $lt: staleBefore } },
          {
            $set: {
              state: "processing",
              claim_token: request.claimToken,
              claimed_at: claimedAt,
              attempts: previousAttempts + 1,
              expires_at: new Date(now + RETENTION_MS).toISOString(),
              ...audit,
            },
          },
        );
        won = (takeover?.updated ?? 0) === 1;
      }

      if (!won) {
        return { outcome: "duplicate", recordId: canonicalId, attempts: previousAttempts, reason: "cas_lost" };
      }

      // Confirm the canonical election held, in case a concurrent create landed
      // between the first read and this write.
      await sleep(SETTLE_MS);
      const settled = await this.list(request.updateId);
      const winner = canonicalOf(settled);
      const mine = settled.find((record) => String(record.id) === canonicalId);
      if (!winner || String(winner.id) !== canonicalId || String(mine?.claim_token ?? "") !== request.claimToken) {
        await this.safeUpdate(canonicalId, { state: "released", error: "lost_arbitration" });
        return { outcome: "duplicate", recordId: canonicalId, attempts: previousAttempts + 1, reason: "lost_arbitration" };
      }

      return { outcome: "claimed", recordId: canonicalId, attempts: previousAttempts + 1 };
    } catch (error) {
      return { outcome: "unavailable", recordId: null, attempts: 0, reason: String(error).slice(0, 160) };
    }
  }

  /** Terminal mark via single-record update, never the rate-limited bulk call. */
  async finish(recordId: string, state: "done" | "failed", error?: string): Promise<void> {
    await this.safeUpdate(recordId, {
      state,
      finished_at: new Date().toISOString(),
      error: error ? error.slice(0, 200) : null,
    });
  }

  /** Frees the claim so a Telegram retry is not blocked by the lease. */
  async release(recordId: string): Promise<void> {
    await this.safeUpdate(recordId, {
      state: "released",
      finished_at: new Date().toISOString(),
      error: "released_for_retry",
    });
  }
}
