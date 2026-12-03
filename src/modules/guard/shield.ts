// NEXUS GUARD — Smart Shield.
//
// Maps observed evidence to a protection level and a bounded response. Responses are
// recommendations: this module never calls Telegram and never punishes a member. An
// AI-generated suspicion is deliberately not an input, so nothing here can punish on suspicion.
import type { RaidAssessment } from "./raid";

export type ShieldMode = "NORMAL" | "ELEVATED" | "CRITICAL" | "CUSTOM";

export interface ShieldEvidence {
  raid: RaidAssessment;
  /** Confirmed detector hits in the current window: flood, spam, links. */
  spamHits: number;
  floodHits: number;
  /** Reserved for a future review queue. Never used to punish on its own. */
  aiSuspicion?: number;
}

export interface ShieldThresholds {
  elevatedSpamHits: number;
  criticalSpamHits: number;
  elevatedFloodHits: number;
  criticalFloodHits: number;
}

export const DEFAULT_SHIELD_THRESHOLDS: ShieldThresholds = {
  elevatedSpamHits: 3,
  criticalSpamHits: 8,
  elevatedFloodHits: 5,
  criticalFloodHits: 12,
};

export type ShieldAction =
  | "notify_owners"
  | "restrict_new_members"
  | "require_verification"
  | "slow_mode"
  | "lockdown";

export interface ShieldDecision {
  mode: ShieldMode;
  actions: ShieldAction[];
  reasons: string[];
}

/** Actions escalate with the level, and CRITICAL never implies more than lockdown. */
const ACTIONS_BY_MODE: Record<ShieldMode, ShieldAction[]> = {
  NORMAL: [],
  ELEVATED: ["notify_owners", "require_verification"],
  CRITICAL: ["notify_owners", "restrict_new_members", "slow_mode"],
  CUSTOM: ["notify_owners"],
};

export function decideShield(
  evidence: ShieldEvidence,
  thresholds: ShieldThresholds = DEFAULT_SHIELD_THRESHOLDS,
  custom?: ShieldMode,
): ShieldDecision {
  if (custom && custom !== "NORMAL") {
    return { mode: "CUSTOM", actions: ACTIONS_BY_MODE.CUSTOM, reasons: ["custom level selected by an owner"] };
  }

  const reasons: string[] = [];
  let critical = evidence.raid.level === "critical";
  let elevated = evidence.raid.level === "elevated";

  if (evidence.spamHits >= thresholds.criticalSpamHits) {
    critical = true;
    reasons.push(`${evidence.spamHits} spam hits`);
  } else if (evidence.spamHits >= thresholds.elevatedSpamHits) {
    elevated = true;
    reasons.push(`${evidence.spamHits} spam hits`);
  }

  if (evidence.floodHits >= thresholds.criticalFloodHits) {
    critical = true;
    reasons.push(`${evidence.floodHits} flood hits`);
  } else if (evidence.floodHits >= thresholds.elevatedFloodHits) {
    elevated = true;
    reasons.push(`${evidence.floodHits} flood hits`);
  }

  if (evidence.raid.level !== "none") reasons.push(evidence.raid.reason);

  // Recorded so an operator can see it, never enough to act. This is the guard against
  // punishing a member on suspicion.
  if (typeof evidence.aiSuspicion === "number" && evidence.aiSuspicion > 0) {
    reasons.push(`ai suspicion ${evidence.aiSuspicion} (review only, never enforced)`);
  }

  const mode: ShieldMode = critical ? "CRITICAL" : elevated ? "ELEVATED" : "NORMAL";
  return { mode, actions: ACTIONS_BY_MODE[mode], reasons };
}

/** De-escalation is automatic once evidence clears, so protection cannot stick forever. */
export function shouldDeescalate(current: ShieldMode, decision: ShieldDecision): boolean {
  if (current === "CUSTOM") return false;
  const rank: Record<ShieldMode, number> = { NORMAL: 0, ELEVATED: 1, CRITICAL: 2, CUSTOM: 2 };
  return rank[decision.mode] < rank[current];
}
