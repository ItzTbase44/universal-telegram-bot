// Delivery bookkeeping. Pure: identity, retry policy and failure classification.

export const MAX_ATTEMPTS = 3;

export function dedupeKey(routeId: string, sourceChatId: number, sourceMessageId: number): string {
  return `${routeId}:${sourceChatId}:${sourceMessageId}`;
}

export type FailureKind = "retryable" | "permanent" | "uncertain";

/**
 * Classifies a Telegram failure from its description.
 *
 * "uncertain" is the important one: a timeout or a network error means the request may
 * already have been delivered, so it is never retried blindly and never reported as
 * failed. Guessing either way would be a false claim.
 */
export function classifyFailure(description: string): FailureKind {
  const text = (description ?? "").toLowerCase();
  if (text.includes("429") || text.includes("too many requests") || text.includes("retry after")) {
    return "retryable";
  }
  if (
    text.includes("timeout") || text.includes("timed out") || text.includes("econnreset") ||
    text.includes("network") || text.includes("fetch failed") || text.includes("socket")
  ) {
    return "uncertain";
  }
  if (
    text.includes("403") || text.includes("forbidden") || text.includes("400") ||
    text.includes("bad request") || text.includes("chat not found") ||
    text.includes("not enough rights") || text.includes("message to copy not found")
  ) {
    return "permanent";
  }
  return "uncertain";
}

export interface RetryDecision {
  retry: boolean;
  reason: string;
}

/** Only a clearly retryable failure is retried, and only while attempts remain. */
export function shouldRetry(kind: FailureKind, attemptsUsed: number): RetryDecision {
  if (attemptsUsed >= MAX_ATTEMPTS) return { retry: false, reason: "attempt limit reached" };
  if (kind === "retryable") return { retry: true, reason: "retryable failure" };
  if (kind === "uncertain") return { retry: false, reason: "outcome uncertain, not retried" };
  return { retry: false, reason: "permanent failure" };
}
