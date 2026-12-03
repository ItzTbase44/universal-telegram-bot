// Execution contexts, so a synthetic probe can never be mistaken for production.
//
// The reserved id range -1009999999000 to -1009999999999 belongs to tests and must never be
// assigned to a real community. Anything in it is TEST: no owner notifications, no production
// statistics, no production authorization. Records are kept, never deleted.

export type ExecutionContext = "TEST" | "SHADOW" | "PRODUCTION";

export const TEST_CHAT_MIN = -1009999999999;
export const TEST_CHAT_MAX = -1009999999000;

export function isTestChat(chatId: number | null | undefined): boolean {
  if (typeof chatId !== "number" || !Number.isFinite(chatId)) return false;
  return chatId >= TEST_CHAT_MIN && chatId <= TEST_CHAT_MAX;
}

export function executionContext(chatId: number | null | undefined): ExecutionContext {
  return isTestChat(chatId) ? "TEST" : "PRODUCTION";
}

/** Production statistics and owner dashboards count only real communities. */
export function countsInProduction(chatId: number | null | undefined): boolean {
  return !isTestChat(chatId);
}

/**
 * A test incident must not wake the owners. A production incident may, subject to the
 * notification cooldown that the guard already applies.
 */
export function shouldNotifyOwners(chatId: number | null | undefined, authorizedForTests = false): boolean {
  return authorizedForTests || !isTestChat(chatId);
}

/** Marks a record so an operator can tell a probe from real traffic at a glance. */
export function contextLabel(chatId: number | null | undefined): string {
  return isTestChat(chatId) ? "context=TEST" : "context=PRODUCTION";
}
