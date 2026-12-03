// src/modules/forwarding/plan.ts
var MAX_ATTEMPTS = 3;
function dedupeKey(routeId, sourceChatId, sourceMessageId) {
  return `${routeId}:${sourceChatId}:${sourceMessageId}`;
}
function classifyFailure(description) {
  const text = (description ?? "").toLowerCase();
  if (text.includes("429") || text.includes("too many requests") || text.includes("retry after")) {
    return "retryable";
  }
  if (text.includes("timeout") || text.includes("timed out") || text.includes("econnreset") || text.includes("network") || text.includes("fetch failed") || text.includes("socket")) {
    return "uncertain";
  }
  if (text.includes("403") || text.includes("forbidden") || text.includes("400") || text.includes("bad request") || text.includes("chat not found") || text.includes("not enough rights") || text.includes("message to copy not found")) {
    return "permanent";
  }
  return "uncertain";
}
function shouldRetry(kind, attemptsUsed) {
  if (attemptsUsed >= MAX_ATTEMPTS) return { retry: false, reason: "attempt limit reached" };
  if (kind === "retryable") return { retry: true, reason: "retryable failure" };
  if (kind === "uncertain") return { retry: false, reason: "outcome uncertain, not retried" };
  return { retry: false, reason: "permanent failure" };
}
export {
  MAX_ATTEMPTS,
  classifyFailure,
  dedupeKey,
  shouldRetry
};
