// src/modules/moderation/duration.ts
var MINUTE_MS = 6e4;
var MAX_DURATION_MINUTES = 365 * 24 * 60;
function parseDuration(text) {
  const raw = text.trim().toLowerCase();
  if (raw.length === 0) return null;
  if (raw === "0" || raw === "permanent" || raw === "forever") return 0;
  const match = /^(\d{1,6})\s*([mhd]?)$/.exec(raw);
  if (!match) return null;
  const value = Number(match[1]);
  if (!Number.isFinite(value) || value < 0) return null;
  const unit = match[2] ?? "m";
  const minutes = unit === "d" ? value * 24 * 60 : unit === "h" ? value * 60 : value;
  if (minutes > MAX_DURATION_MINUTES) return null;
  return minutes;
}
function expiryFrom(minutes, now = Date.now()) {
  if (minutes <= 0) return "";
  return new Date(now + minutes * MINUTE_MS).toISOString();
}
function isExpired(expiresAt, now = Date.now()) {
  if (expiresAt.length === 0) return false;
  const at = Date.parse(expiresAt);
  if (Number.isNaN(at)) return false;
  return at <= now;
}
function untilSeconds(minutes, now = Date.now()) {
  if (minutes <= 0) return 0;
  return Math.floor((now + minutes * MINUTE_MS) / 1e3);
}
function humanDuration(minutes) {
  if (minutes <= 0) return "permanent";
  if (minutes < 60) return `${minutes}m`;
  if (minutes < 60 * 24) return `${Math.round(minutes / 60)}h`;
  return `${Math.round(minutes / (60 * 24))}d`;
}
export {
  MAX_DURATION_MINUTES,
  MINUTE_MS,
  expiryFrom,
  humanDuration,
  isExpired,
  parseDuration,
  untilSeconds
};
