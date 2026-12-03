// Group statistics.
//
// Every number here comes from a real bounded read. Nothing is estimated. When a read
// comes back truncated the count is reported as a lower bound and flagged unverified,
// because claiming a total that was never fully read would be a fake number.

export interface StatCount {
  value: number;
  /** False when the read was truncated, so the number is a floor, not a total. */
  exact: boolean;
}

export interface CountClient {
  filter(
    query: Record<string, unknown>,
    options?: { limit?: number },
  ): Promise<{ items?: unknown[]; has_more?: boolean }>;
}

export const STAT_CAP = 200;

export async function countRows(
  client: CountClient,
  query: Record<string, unknown>,
  cap = STAT_CAP,
): Promise<StatCount> {
  try {
    const page = await client.filter(query, { limit: cap });
    const items = page.items ?? [];
    const truncated = page.has_more === true || items.length >= cap;
    return { value: items.length, exact: !truncated };
  } catch {
    return { value: 0, exact: false };
  }
}

export interface GroupStats {
  moderation: StatCount;
  warnings: StatCount;
  filters: StatCount;
  welcome: StatCount;
  allExact: boolean;
}

export interface StatsClients {
  moderationEvents: CountClient;
  warnings: CountClient;
  filterEvents: CountClient;
  welcomeEvents: CountClient;
}

/**
 * Four bounded reads, one per source. Called only from /groupstats, never per message,
 * so this adds nothing to the clean-message cost.
 */
export async function collectStats(clients: StatsClients, chatId: number): Promise<GroupStats> {
  const [moderation, warnings, filters, welcome] = await Promise.all([
    countRows(clients.moderationEvents, { chat_id: chatId }),
    countRows(clients.warnings, { chat_id: chatId, state: "active" }),
    countRows(clients.filterEvents, { chat_id: chatId }),
    countRows(clients.welcomeEvents, { chat_id: chatId }),
  ]);
  return {
    moderation,
    warnings,
    filters,
    welcome,
    allExact: moderation.exact && warnings.exact && filters.exact && welcome.exact,
  };
}

export function formatCount(lang: "en" | "bn" | "ar", stat: StatCount): string {
  if (!stat.exact) return `${stat.value}+ (${lang === "bn" ? "যাচাই হয়নি" : "unverified"})`;
  return String(stat.value);
}
