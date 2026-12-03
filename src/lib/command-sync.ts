// Remembers the last command-menu synchronization so the menu is not pushed on every update.
//
// The push happens at deploy time and on /sync. This row is only a stamp: what was pushed,
// when, and whether it succeeded.

export interface SyncStamp {
  scope: string;
  language: string;
  commandCount: number;
  hash: string;
  syncedAt: string;
  ok: boolean;
  detail: string;
}

export interface CommandSyncRepository {
  last: () => Promise<SyncStamp | null>;
  record: (stamp: SyncStamp) => Promise<boolean>;
}

export function shouldSync(stamp: SyncStamp | null, hash: string, maxAgeMs = 24 * 60 * 60 * 1000): boolean {
  if (!stamp) return true;
  if (!stamp.ok) return true;
  if (stamp.hash !== hash) return true;
  const then = Date.parse(stamp.syncedAt);
  if (!Number.isFinite(then)) return true;
  return Date.now() - then > maxAgeMs;
}
