// Feature status. The project's honest ledger: what is built, what is tested, what has been
// seen working against real Telegram, and what is blocked waiting on something outside the
// code. Nothing here is inferred from a command existing, and no entry is upgraded without
// evidence.
export type FeatureStatus =
  | "NOT_IMPLEMENTED"
  | "IMPLEMENTED"
  | "UNIT_TESTED"
  | "INTEGRATION_TESTED"
  | "LIVE_VERIFIED"
  | "PRODUCTION_ENABLED"
  | "BLOCKED";

export const STATUS_ORDER: FeatureStatus[] = [
  "PRODUCTION_ENABLED",
  "LIVE_VERIFIED",
  "INTEGRATION_TESTED",
  "UNIT_TESTED",
  "IMPLEMENTED",
  "BLOCKED",
  "NOT_IMPLEMENTED",
];

export interface FeatureStatusEntry {
  status: FeatureStatus;
  /** Why it is where it is, in one line. Never a guess. */
  note: string;
}

export const FEATURE_STATUS: Record<string, FeatureStatusEntry> = {
  groups: { status: "LIVE_VERIFIED", note: "adda group registered, panel and doctor exercised live" },
  antispam: { status: "LIVE_VERIFIED", note: "detection logs live in dry mode; enforcement not enabled" },
  filters: { status: "LIVE_VERIFIED", note: "filter engine and rules exercised on the test group" },
  moderation: { status: "UNIT_TESTED", note: "executor journaled; no consenting subject to moderate live" },
  welcome: { status: "LIVE_VERIFIED", note: "welcome settings changed and snapshotted live" },
  groupmanager: { status: "LIVE_VERIFIED", note: "settings, language and DNA history exercised live" },
  channels: { status: "LIVE_VERIFIED", note: "Itz Adda registered, permissions read live" },
  forwarding: { status: "INTEGRATION_TESTED", note: "copy path journaled; no route configured live" },
  automation: { status: "NOT_IMPLEMENTED", note: "rules engine not built" },
  scheduled: { status: "NOT_IMPLEMENTED", note: "durable scheduler not built" },
  broadcast: { status: "NOT_IMPLEMENTED", note: "stub only; must not be activated" },
  ai: { status: "NOT_IMPLEMENTED", note: "NEXUS AI not built" },
  security: { status: "INTEGRATION_TESTED", note: "journal, owner console, GUARD event path wired; enforcement off, captcha and night schedule not operational" },
  health: { status: "LIVE_VERIFIED", note: "health and reliability views answered live" },
};

export function statusFor(key: string): FeatureStatusEntry {
  return FEATURE_STATUS[key] ?? { status: "NOT_IMPLEMENTED", note: "no status recorded" };
}

export function countByStatus(keys: string[]): Record<FeatureStatus, number> {
  const counts = Object.fromEntries(STATUS_ORDER.map((s) => [s, 0])) as Record<FeatureStatus, number>;
  for (const key of keys) counts[statusFor(key).status] += 1;
  return counts;
}
