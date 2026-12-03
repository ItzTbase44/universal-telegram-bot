// Membership evidence store.
//
// Anti-raid needs a real join history. Telegram does not provide one, so the bot records the
// transitions it actually observes and nothing else. Three states are kept distinct on purpose:
// zero observed joins, no evidence at all, and storage unavailable. Treating any of them as
// "the community is safe" would be a false reassurance.
import type { SystemEventSink } from "../../types";
import type { MembershipKind } from "../../lib/events";

export type EvidenceStatus = "ok" | "empty" | "unavailable";

export interface EvidenceClient {
  filter(
    query: Record<string, unknown>,
    options?: { limit?: number; sort?: string },
  ): Promise<{ items?: Array<Record<string, unknown>> }>;
}

export interface EvidenceRow {
  kind: string;
  userId: number | null;
  at: string;
}

export interface JoinEvidence {
  status: EvidenceStatus;
  /** Join timestamps inside the window, unix milliseconds. */
  joins: number[];
  /** Rows the store returned, so an operator can see the sample size. */
  sampled: number;
  detail: string;
}

const JOIN_KIND = "membership.join";
const MAX_SAMPLE = 50;

export class MembershipEvidence {
  constructor(
    private readonly client: EvidenceClient,
    private readonly sink: SystemEventSink,
  ) {}

  /** Records one observed transition. Returns false when the store refused the write. */
  async record(input: { chatId: number; userId: number | null; kind: MembershipKind; at: number }): Promise<boolean> {
    const map: Record<MembershipKind, string> = {
      joined: "membership.join",
      left: "membership.left",
      removed: "membership.removed",
      promoted: "membership.promoted",
      status: "membership.status",
      bot: "membership.bot",
    };
    try {
      await this.sink({
        kind: "module",
        actorId: input.userId,
        chatId: input.chatId,
        action: map[input.kind],
        outcome: "info",
        detail: new Date(input.at).toISOString(),
      });
      return true;
    } catch {
      return false;
    }
  }

  /**
   * Joins inside the window. One bounded read per assessment: the store is filtered by
   * community and kind, then trimmed locally, so the query cost does not grow with history.
   */
  async joinsSince(chatId: number, sinceMs: number): Promise<JoinEvidence> {
    let rows: Array<Record<string, unknown>> = [];
    try {
      const page = await this.client.filter({ chat_id: chatId, action: JOIN_KIND }, { limit: MAX_SAMPLE, sort: "-at" });
      rows = page?.items ?? [];
    } catch (error) {
      return { status: "unavailable", joins: [], sampled: 0, detail: `evidence store unreachable: ${String(error).slice(0, 60)}` };
    }

    const joins = rows
      .map((row) => Date.parse(String(row.at ?? "")))
      .filter((at) => Number.isFinite(at) && at >= sinceMs);

    if (rows.length === 0) {
      return { status: "empty", joins, sampled: 0, detail: "no joins have been observed for this community since evidence recording began" };
    }
    return { status: "ok", joins, sampled: rows.length, detail: `${rows.length} recent join records sampled` };
  }

  async recent(chatId: number, limit = 10): Promise<EvidenceRow[]> {
    try {
      const page = await this.client.filter({ chat_id: chatId }, { limit, sort: "-at" });
      return (page?.items ?? []).map((row) => ({
        kind: String(row.kind ?? "unknown"),
        userId: row.actor_id == null ? null : Number(row.actor_id),
        at: String(row.at ?? ""),
      }));
    } catch {
      return [];
    }
  }
}
