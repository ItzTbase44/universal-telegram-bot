// Duration parsing and expiry arithmetic.

export const MINUTE_MS = 60_000;
export const MAX_DURATION_MINUTES = 365 * 24 * 60;

/**
 * "30m", "2h", "1d", "7d", or a bare number of minutes. "0" means permanent.
 * Returns null when the text cannot be understood, so a typo never becomes a ban.
 */
export function parseDuration(text: string): number | null {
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

/** ISO expiry for a duration, or empty string for permanent. */
export function expiryFrom(minutes: number, now = Date.now()): string {
  if (minutes <= 0) return "";
  return new Date(now + minutes * MINUTE_MS).toISOString();
}

export function isExpired(expiresAt: string, now = Date.now()): boolean {
  if (expiresAt.length === 0) return false;
  const at = Date.parse(expiresAt);
  if (Number.isNaN(at)) return false;
  return at <= now;
}

/** Telegram wants unix seconds, with 0 meaning "until lifted". */
export function untilSeconds(minutes: number, now = Date.now()): number {
  if (minutes <= 0) return 0;
  return Math.floor((now + minutes * MINUTE_MS) / 1000);
}

export function humanDuration(minutes: number): string {
  if (minutes <= 0) return "permanent";
  if (minutes < 60) return `${minutes}m`;
  if (minutes < 60 * 24) return `${Math.round(minutes / 60)}h`;
  return `${Math.round(minutes / (60 * 24))}d`;
}
