// src/modules/guard/raid.ts
var DEFAULT_RAID_THRESHOLDS = {
  windowSeconds: 120,
  elevatedJoins: 8,
  criticalJoins: 15
};
function assessRaid(joinTimes, now, thresholds = DEFAULT_RAID_THRESHOLDS) {
  const windowMs = Math.max(1, thresholds.windowSeconds) * 1e3;
  const inWindow = joinTimes.filter((at) => Number.isFinite(at) && now - at <= windowMs && at <= now);
  const joinsInWindow = inWindow.length;
  const perMinute = Math.round(joinsInWindow / (windowMs / 6e4) * 10) / 10;
  if (joinsInWindow >= thresholds.criticalJoins) {
    return { level: "critical", joinsInWindow, perMinute, reason: `${joinsInWindow} joins in ${thresholds.windowSeconds}s` };
  }
  if (joinsInWindow >= thresholds.elevatedJoins) {
    return { level: "elevated", joinsInWindow, perMinute, reason: `${joinsInWindow} joins in ${thresholds.windowSeconds}s` };
  }
  return { level: "none", joinsInWindow, perMinute, reason: "join rate within thresholds" };
}
export {
  DEFAULT_RAID_THRESHOLDS,
  assessRaid
};
