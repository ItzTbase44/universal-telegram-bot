// src/lib/groupstats.ts
var STAT_CAP = 200;
async function countRows(client, query, cap = STAT_CAP) {
  try {
    const page = await client.filter(query, { limit: cap });
    const items = page.items ?? [];
    const truncated = page.has_more === true || items.length >= cap;
    return { value: items.length, exact: !truncated };
  } catch {
    return { value: 0, exact: false };
  }
}
async function collectStats(clients, chatId) {
  const [moderation, warnings, filters, welcome] = await Promise.all([
    countRows(clients.moderationEvents, { chat_id: chatId }),
    countRows(clients.warnings, { chat_id: chatId, state: "active" }),
    countRows(clients.filterEvents, { chat_id: chatId }),
    countRows(clients.welcomeEvents, { chat_id: chatId })
  ]);
  return {
    moderation,
    warnings,
    filters,
    welcome,
    allExact: moderation.exact && warnings.exact && filters.exact && welcome.exact
  };
}
function formatCount(lang, stat) {
  if (!stat.exact) return `${stat.value}+ (${lang === "bn" ? "\u09AF\u09BE\u099A\u09BE\u0987 \u09B9\u09AF\u09BC\u09A8\u09BF" : "unverified"})`;
  return String(stat.value);
}
export {
  STAT_CAP,
  collectStats,
  countRows,
  formatCount
};
