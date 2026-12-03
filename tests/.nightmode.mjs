// src/modules/guard/nightmode.ts
var DEFAULT_NIGHT_WINDOW = {
  enabled: false,
  startHour: 23,
  endHour: 6,
  timezone: "Asia/Riyadh"
};
function localHour(now, timezone) {
  try {
    const formatted = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", hour12: false, timeZone: timezone }).format(new Date(now));
    const hour = Number.parseInt(formatted, 10);
    return Number.isFinite(hour) ? hour % 24 : 0;
  } catch {
    return -1;
  }
}
function isNightNow(now, window = DEFAULT_NIGHT_WINDOW) {
  if (!window.enabled) return false;
  const hour = localHour(now, window.timezone);
  if (hour < 0) return false;
  const { startHour, endHour } = window;
  if (startHour === endHour) return false;
  return startHour < endHour ? hour >= startHour && hour < endHour : hour >= startHour || hour < endHour;
}
export {
  DEFAULT_NIGHT_WINDOW,
  isNightNow,
  localHour
};
