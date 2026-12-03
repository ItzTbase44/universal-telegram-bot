// NEXUS GATE — join requests, approval policy and invite link validation.
//
// A stored request is evidence that the bot saw a request, never proof that it is still
// pending in Telegram: another administrator may have approved it already. Every decision is
// therefore re-checked against Telegram and journaled before it is executed.
import type { SystemEventSink } from "../types";

export interface GateClient {
  filter(
    query: Record<string, unknown>,
    options?: { limit?: number; sort?: string },
  ): Promise<{ items?: Array<Record<string, unknown>> }>;
}

export type ApprovalPolicy = "manual" | "auto";
export const DEFAULT_APPROVAL_POLICY: ApprovalPolicy = "manual";
/** Telegram expires join requests on its own schedule; this is the bot's own staleness bound. */
export const REQUEST_TTL_MS = 24 * 60 * 60 * 1000;
const MAX_ROWS = 50;

export interface PendingRequest {
  userId: number;
  at: string;
  linkName: string | null;
  stale: boolean;
}

export interface GateSnapshot {
  requests: PendingRequest[];
  approved: number;
  rejected: number;
  stale: number;
  unavailable: boolean;
  policy: ApprovalPolicy;
  /** True when the store returned nothing, which is not the same as "nothing pending". */
  empty: boolean;
}

export function parsePolicy(value: unknown): ApprovalPolicy {
  return String(value ?? "").trim().toLowerCase() === "auto" ? "auto" : DEFAULT_APPROVAL_POLICY;
}

export function isStale(at: string, now: number, ttlMs = REQUEST_TTL_MS): boolean {
  const parsed = Date.parse(at);
  if (!Number.isFinite(parsed)) return true;
  return now - parsed > ttlMs;
}

/**
 * Automatic approval is only ever taken when an administrator has explicitly chosen it, and a
 * verification requirement still blocks it. Default is manual, so this returns false by default.
 */
export function canAutoApprove(
  policy: ApprovalPolicy,
  options: { requireVerification: boolean; verified: boolean; stale: boolean },
): { approved: boolean; reason: string } {
  if (policy !== "auto") return { approved: false, reason: "policy is manual review" };
  if (options.stale) return { approved: false, reason: "request is stale" };
  if (options.requireVerification && !options.verified) {
    return { approved: false, reason: "verification is required and not completed" };
  }
  return { approved: true, reason: "automatic approval policy" };
}

export interface InviteLinkOptions {
  name?: string | null;
  expireSeconds?: number | null;
  memberLimit?: number | null;
  createsJoinRequest?: boolean;
}

/** Telegram rejects some combinations, so they are refused here with a reason instead. */
export function validateInviteOptions(options: InviteLinkOptions): { ok: true } | { ok: false; reason: string } {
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

/** The request key deduplicates redelivered requests for the same person and timestamp. */
export function requestKey(chatId: number, userId: number, at: string): string {
  return `${chatId}:${userId}:${Math.floor(Date.parse(at) / 1000)}`;
}

export class JoinRequestStore {
  constructor(
    private readonly client: GateClient,
    private readonly sink: SystemEventSink,
  ) {}

  async record(input: { chatId: number; userId: number; at: string; linkName: string | null }): Promise<boolean> {
    try {
      await this.sink({
        kind: "module",
        actorId: input.userId,
        chatId: input.chatId,
        action: "gate.join_request",
        outcome: "info",
        detail: `${input.at}|${input.linkName ?? ""}`.slice(0, 200),
      });
      return true;
    } catch {
      return false;
    }
  }

  async decide(input: {
    chatId: number;
    userId: number;
    decision: "approved" | "rejected";
    actorId: number | null;
    at: string;
  }): Promise<boolean> {
    try {
      await this.sink({
        kind: "module",
        actorId: input.actorId,
        chatId: input.chatId,
        action: "gate.decision",
        outcome: input.decision === "approved" ? "allowed" : "denied",
        detail: `${input.decision}|${input.userId}|${input.at}`.slice(0, 200),
      });
      return true;
    } catch {
      return false;
    }
  }

  async setPolicy(chatId: number, policy: ApprovalPolicy, actorId: number | null): Promise<boolean> {
    try {
      await this.sink({
        kind: "module",
        actorId,
        chatId,
        action: "gate.policy",
        outcome: "allowed",
        detail: policy,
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
  async snapshot(chatId: number, now: number): Promise<GateSnapshot> {
    const base: GateSnapshot = {
      requests: [],
      approved: 0,
      rejected: 0,
      stale: 0,
      unavailable: false,
      policy: DEFAULT_APPROVAL_POLICY,
      empty: false,
    };
    let requestRows: Array<Record<string, unknown>> = [];
    let decisionRows: Array<Record<string, unknown>> = [];
    let policyRows: Array<Record<string, unknown>> = [];
    try {
      const [requests, decisions, policies] = await Promise.all([
        this.client.filter({ chat_id: chatId, action: "gate.join_request" }, { limit: MAX_ROWS, sort: "-at" }),
        this.client.filter({ chat_id: chatId, action: "gate.decision" }, { limit: MAX_ROWS, sort: "-at" }),
        this.client.filter({ chat_id: chatId, action: "gate.policy" }, { limit: 3, sort: "-at" }),
      ]);
      requestRows = requests?.items ?? [];
      decisionRows = decisions?.items ?? [];
      policyRows = policies?.items ?? [];
    } catch {
      return { ...base, unavailable: true };
    }

    const decided = new Set<number>();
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

    const seen = new Set<number>();
    const requests: PendingRequest[] = [];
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
      empty: requestRows.length === 0,
    };
  }
}
