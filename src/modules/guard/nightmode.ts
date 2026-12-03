// NEXUS GUARD — night mode window.
//
// Times are stored in UTC and evaluated in the community's timezone, which defaults to
// Asia/Riyadh. A window that crosses midnight is supported, because that is the common case.
export interface NightWindow {
  enabled: boolean;
  startHour: number;
  endHour: number;
  timezone: string;
}

export const DEFAULT_NIGHT_WINDOW: NightWindow = {
  enabled: false,
  startHour: 23,
  endHour: 6,
  timezone: "Asia/Riyadh",
};

export function localHour(now: number, timezone: string): number {
  try {
    const formatted = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", hour12: false, timeZone: timezone }).format(new Date(now));
    const hour = Number.parseInt(formatted, 10);
    return Number.isFinite(hour) ? hour % 24 : 0;
  } catch {
    // An invalid timezone must not silently enable a lock, so it fails closed to "not night".
    return -1;
  }
}

export function isNightNow(now: number, window: NightWindow = DEFAULT_NIGHT_WINDOW): boolean {
  if (!window.enabled) return false;
  const hour = localHour(now, window.timezone);
  if (hour < 0) return false;
  const { startHour, endHour } = window;
  if (startHour === endHour) return false;
  return startHour < endHour ? hour >= startHour && hour < endHour : hour >= startHour || hour < endHour;
}
