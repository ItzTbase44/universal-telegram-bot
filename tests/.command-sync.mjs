// src/lib/command-sync.ts
function shouldSync(stamp, hash, maxAgeMs = 24 * 60 * 60 * 1e3) {
  if (!stamp) return true;
  if (!stamp.ok) return true;
  if (stamp.hash !== hash) return true;
  const then = Date.parse(stamp.syncedAt);
  if (!Number.isFinite(then)) return true;
  return Date.now() - then > maxAgeMs;
}
export {
  shouldSync
};
