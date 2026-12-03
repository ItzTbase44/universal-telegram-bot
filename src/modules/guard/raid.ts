// NEXUS GUARD — anti-raid assessment.
//
// Observable evidence only: timestamps of joins the bot actually saw. Nothing here reads
// member identity beyond counting, and nothing acts. The assessment is a recommendation that
// the shield turns into a bounded response.
export interface RaidThresholds {
  windowSeconds: number;
  elevatedJoins: number;
  criticalJoins: number;
}

export const DEFAULT_RAID_THRESHOLDS: RaidThresholds = {
  windowSeconds: 120,
  elevatedJoins: 8,
  criticalJoins: 15,
};

export type RaidLevel = "none" | "elevated" | "critical";

export interface RaidAssessment {
  level: RaidLevel;
  joinsInWindow: number;
  perMinute: number;
  reason: string;
}

/** Joins are unix milliseconds. Older entries are ignored, so a stale burst cannot linger. */
export function assessRaid(
  joinTimes: number[],
  now: number,
  thresholds: RaidThresholds = DEFAULT_RAID_THRESHOLDS,
): RaidAssessment {
  const windowMs = Math.max(1, thresholds.windowSeconds) * 1000;
  const inWindow = joinTimes.filter((at) => Number.isFinite(at) && now - at <= windowMs && at <= now);
  const joinsInWindow = inWindow.length;
  const perMinute = Math.round((joinsInWindow / (windowMs / 60000)) * 10) / 10;

  if (joinsInWindow >= thresholds.criticalJoins) {
    return { level: "critical", joinsInWindow, perMinute, reason: `${joinsInWindow} joins in ${thresholds.windowSeconds}s` };
  }
  if (joinsInWindow >= thresholds.elevatedJoins) {
    return { level: "elevated", joinsInWindow, perMinute, reason: `${joinsInWindow} joins in ${thresholds.windowSeconds}s` };
  }
  return { level: "none", joinsInWindow, perMinute, reason: "join rate within thresholds" };
}
