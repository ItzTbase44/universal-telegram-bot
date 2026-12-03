// src/modules/guard/evidence.ts
var JOIN_KIND = "membership.join";
var MAX_SAMPLE = 50;
var MembershipEvidence = class {
  constructor(client, sink) {
    this.client = client;
    this.sink = sink;
  }
  /** Records one observed transition. Returns false when the store refused the write. */
  async record(input) {
    const map = {
      joined: "membership.join",
      left: "membership.left",
      removed: "membership.removed",
      promoted: "membership.promoted",
      status: "membership.status",
      bot: "membership.bot"
    };
    try {
      await this.sink({
        kind: "module",
        actorId: input.userId,
        chatId: input.chatId,
        action: map[input.kind],
        outcome: "info",
        detail: new Date(input.at).toISOString()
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
  async joinsSince(chatId, sinceMs) {
    let rows = [];
    try {
      const page = await this.client.filter({ chat_id: chatId, action: JOIN_KIND }, { limit: MAX_SAMPLE, sort: "-at" });
      rows = page?.items ?? [];
    } catch (error) {
      return { status: "unavailable", joins: [], sampled: 0, detail: `evidence store unreachable: ${String(error).slice(0, 60)}` };
    }
    const joins = rows.map((row) => Date.parse(String(row.at ?? ""))).filter((at) => Number.isFinite(at) && at >= sinceMs);
    if (rows.length === 0) {
      return { status: "empty", joins, sampled: 0, detail: "no joins have been observed for this community since evidence recording began" };
    }
    return { status: "ok", joins, sampled: rows.length, detail: `${rows.length} recent join records sampled` };
  }
  async recent(chatId, limit = 10) {
    try {
      const page = await this.client.filter({ chat_id: chatId }, { limit, sort: "-at" });
      return (page?.items ?? []).map((row) => ({
        kind: String(row.kind ?? "unknown"),
        userId: row.actor_id == null ? null : Number(row.actor_id),
        at: String(row.at ?? "")
      }));
    } catch {
      return [];
    }
  }
};
export {
  MembershipEvidence
};
