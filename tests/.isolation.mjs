// src/lib/test-isolation.ts
var TEST_CHAT_MIN = -1009999999999;
var TEST_CHAT_MAX = -1009999999e3;
function isTestChat(chatId) {
  if (typeof chatId !== "number" || !Number.isFinite(chatId)) return false;
  return chatId >= TEST_CHAT_MIN && chatId <= TEST_CHAT_MAX;
}
function executionContext(chatId) {
  return isTestChat(chatId) ? "TEST" : "PRODUCTION";
}
function countsInProduction(chatId) {
  return !isTestChat(chatId);
}
function shouldNotifyOwners(chatId, authorizedForTests = false) {
  return authorizedForTests || !isTestChat(chatId);
}
function contextLabel(chatId) {
  return isTestChat(chatId) ? "context=TEST" : "context=PRODUCTION";
}
export {
  TEST_CHAT_MAX,
  TEST_CHAT_MIN,
  contextLabel,
  countsInProduction,
  executionContext,
  isTestChat,
  shouldNotifyOwners
};
