// src/modules/guard/shield.ts
var DEFAULT_SHIELD_THRESHOLDS = {
  elevatedSpamHits: 3,
  criticalSpamHits: 8,
  elevatedFloodHits: 5,
  criticalFloodHits: 12
};
var ACTIONS_BY_MODE = {
  NORMAL: [],
  ELEVATED: ["notify_owners", "require_verification"],
  CRITICAL: ["notify_owners", "restrict_new_members", "slow_mode"],
  CUSTOM: ["notify_owners"]
};
function decideShield(evidence, thresholds = DEFAULT_SHIELD_THRESHOLDS, custom) {
  if (custom && custom !== "NORMAL") {
    return { mode: "CUSTOM", actions: ACTIONS_BY_MODE.CUSTOM, reasons: ["custom level selected by an owner"] };
  }
  const reasons = [];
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
  if (typeof evidence.aiSuspicion === "number" && evidence.aiSuspicion > 0) {
    reasons.push(`ai suspicion ${evidence.aiSuspicion} (review only, never enforced)`);
  }
  const mode = critical ? "CRITICAL" : elevated ? "ELEVATED" : "NORMAL";
  return { mode, actions: ACTIONS_BY_MODE[mode], reasons };
}
function shouldDeescalate(current, decision) {
  if (current === "CUSTOM") return false;
  const rank = { NORMAL: 0, ELEVATED: 1, CRITICAL: 2, CUSTOM: 2 };
  return rank[decision.mode] < rank[current];
}
export {
  DEFAULT_SHIELD_THRESHOLDS,
  decideShield,
  shouldDeescalate
};
