// src/lib/gate.ts
var DEFAULT_APPROVAL_POLICY = "manual";
var REQUEST_TTL_MS = 24 * 60 * 60 * 1e3;
var MAX_ROWS = 50;
function parsePolicy(value) {
  return String(value ?? "").trim().toLowerCase() === "auto" ? "auto" : DEFAULT_APPROVAL_POLICY;
}
function isStale(at, now, ttlMs = REQUEST_TTL_MS) {
  const parsed = Date.parse(at);
  if (!Number.isFinite(parsed)) return true;
  return now - parsed > ttlMs;
}
function canAutoApprove(policy, options) {
  if (policy !== "auto") return { approved: false, reason: "policy is manual review" };
  if (options.stale) return { approved: false, reason: "request is stale" };
  if (options.requireVerification && !options.verified) {
    return { approved: false, reason: "verification is required and not completed" };
  }
  return { approved: true, reason: "automatic approval policy" };
}
function validateInviteOptions(options) {
  const name = options.name ?? null;
  if (name !== null && name.trim().length === 0) return { ok: false, reason: "a name cannot be blank" };
  if (name !== null && name.length > 32) return { ok: false, reason: "a name is limited to 32 characters" };
  if (options.expireSeconds != null && (!Number.isFinite(options.expireSeconds) || options.expireSeconds <= 0)) {
    return { ok: false, reason: "expiry must be a positive number of seconds" };
  }
  if (options.memberLimit != null) {
    if (!Number.isFinite(options.memberLimit) || options.memberLimit < 1) {
      return { ok: false, reason: "the member limit must be at least 1" };
    }
    if (options.createsJoinRequest) {
      return { ok: false, reason: "Telegram does not allow a member limit on a join-request link" };
    }
  }
  return { ok: true };
}
function requestKey(chatId, userId, at) {
  return `${chatId}:${userId}:${Math.floor(Date.parse(at) / 1e3)}`;
}
var JoinRequestStore = class {
  constructor(client, sink) {
    this.client = client;
    this.sink = sink;
  }
  async record(input) {
    try {
      await this.sink({
        kind: "module",
        actorId: input.userId,
        chatId: input.chatId,
        action: "gate.join_request",
        outcome: "info",
        detail: `${input.at}|${input.linkName ?? ""}`.slice(0, 200)
      });
      return true;
    } catch {
      return false;
    }
  }
  async decide(input) {
    try {
      await this.sink({
        kind: "module",
        actorId: input.actorId,
        chatId: input.chatId,
        action: "gate.decision",
        outcome: input.decision === "approved" ? "allowed" : "denied",
        detail: `${input.decision}|${input.userId}|${input.at}`.slice(0, 200)
      });
      return true;
    } catch {
      return false;
    }
  }
  async setPolicy(chatId, policy, actorId) {
    try {
      await this.sink({
        kind: "module",
        actorId,
        chatId,
        action: "gate.policy",
        outcome: "allowed",
        detail: policy
      });
      return true;
    } catch {
      return false;
    }
  }
  /**
   * One snapshot for the whole GATE screen: two bounded reads, computed locally, so opening the
   * menu does not cost a query per row.
   */
  async snapshot(chatId, now) {
    const base = {
      requests: [],
      approved: 0,
      rejected: 0,
      stale: 0,
      unavailable: false,
      policy: DEFAULT_APPROVAL_POLICY,
      empty: false
    };
    let requestRows = [];
    let decisionRows = [];
    let policyRows = [];
    try {
      const [requests2, decisions, policies] = await Promise.all([
        this.client.filter({ chat_id: chatId, action: "gate.join_request" }, { limit: MAX_ROWS, sort: "-at" }),
        this.client.filter({ chat_id: chatId, action: "gate.decision" }, { limit: MAX_ROWS, sort: "-at" }),
        this.client.filter({ chat_id: chatId, action: "gate.policy" }, { limit: 3, sort: "-at" })
      ]);
      requestRows = requests2?.items ?? [];
      decisionRows = decisions?.items ?? [];
      policyRows = policies?.items ?? [];
    } catch {
      return { ...base, unavailable: true };
    }
    const decided = /* @__PURE__ */ new Set();
    let approved = 0;
    let rejected = 0;
    for (const row of decisionRows) {
      const [decision, userId] = String(row.detail ?? "").split("|");
      const id = Number(userId);
      if (!Number.isFinite(id)) continue;
      decided.add(id);
      if (decision === "approved") approved += 1;
      else if (decision === "rejected") rejected += 1;
    }
    const seen = /* @__PURE__ */ new Set();
    const requests = [];
    let stale = 0;
    for (const row of requestRows) {
      const userId = Number(row.actor_id);
      if (!Number.isFinite(userId) || seen.has(userId) || decided.has(userId)) continue;
      seen.add(userId);
      const [at = "", linkName = ""] = String(row.detail ?? "").split("|");
      const staleRow = isStale(at, now);
      if (staleRow) stale += 1;
      requests.push({ userId, at, linkName: linkName || null, stale: staleRow });
    }
    return {
      requests,
      approved,
      rejected,
      stale,
      unavailable: false,
      policy: parsePolicy(policyRows[0]?.detail),
      empty: requestRows.length === 0
    };
  }
};
export {
  DEFAULT_APPROVAL_POLICY,
  JoinRequestStore,
  REQUEST_TTL_MS,
  canAutoApprove,
  isStale,
  parsePolicy,
  requestKey,
  validateInviteOptions
};
