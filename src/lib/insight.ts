// NEXUS INSIGHT — evidence-based reporting.
//
// Every number comes from stored rows. Where a read cannot be trusted, or a listing hit its cap,
// the report says so instead of printing a number that looks exact. Nothing here writes.
//
// Time range filtering happens locally against the row timestamp because the shared entity client
// does not guarantee server-side comparison operators; a capped listing is reported as capped.

export type RangeKey = "today" | "7d" | "30d" | "all";

export interface Range {
  key: RangeKey;
  label: string;
  since: string | null;
}

export interface RowClient {
  filter(query: Record<string, unknown>, options?: { limit?: number; sort?: string }): Promise<{ items?: Array<Record<string, unknown>> }>;
}

export interface Count {
  /** Rows observed inside the range. */
  value: number;
  /** "exact" when the listing was not capped, "capped" when more rows may exist. */
  coverage: "exact" | "capped" | "unavailable";
}

export const LISTING_CAP = 100;

export function parseRangeKey(value: unknown): RangeKey {
  const raw = String(value ?? "").toLowerCase();
  return raw === "7d" || raw === "30d" || raw === "all" ? (raw as RangeKey) : "today";
}

export function rangeFor(key: RangeKey, now = Date.now()): Range {
  const label = key === "today" ? "today" : key === "7d" ? "last 7 days" : key === "30d" ? "last 30 days" : "all stored history";
  if (key === "all") return { key, label, since: null };
  const hours = key === "today" ? 24 : key === "7d" ? 24 * 7 : 24 * 30;
  return { key, label, since: new Date(now - hours * 3600_000).toISOString() };
}

function stampOf(row: Record<string, unknown>): string {
  for (const field of ["at", "created_date", "applied_at", "published_at", "synced_at", "updated_at"]) {
    const value = row[field];
    if (typeof value === "string" && value.length >= 10) return value;
  }
  return "";
}

export function withinRange(row: Record<string, unknown>, range: Range): boolean {
  if (!range.since) return true;
  const stamp = stampOf(row);
  if (stamp === "") return false;
  return stamp >= range.since;
}

/** Reads at most one capped page and reports the coverage honestly. */
export async function countRows(client: RowClient | null, range: Range, query: Record<string, unknown> = {}): Promise<Count> {
  if (!client) return { value: 0, coverage: "unavailable" };
  try {
    const page = await client.filter(query, { limit: LISTING_CAP, sort: "-created_date" });
    const items = page.items ?? [];
    const matched = items.filter((row) => withinRange(row, range));
    return { value: matched.length, coverage: items.length >= LISTING_CAP ? "capped" : "exact" };
  } catch {
    return { value: 0, coverage: "unavailable" };
  }
}

export function renderCount(label: string, count: Count): string {
  if (count.coverage === "unavailable") return `${label}: <i>unavailable</i>`;
  if (count.coverage === "capped") return `${label}: ${count.value}+ <i>(listing capped, more may exist)</i>`;
  return `${label}: ${count.value}`;
}

export function groupByField(rows: Array<Record<string, unknown>>, field: string): Record<string, number> {
  const out: Record<string, number> = {};
  for (const row of rows) {
    const key = String(row[field] ?? "unknown");
    out[key] = (out[key] ?? 0) + 1;
  }
  return out;
}

export function renderBreakdown(title: string, buckets: Record<string, number>): string {
  const entries = Object.entries(buckets).sort((a, b) => b[1] - a[1]).slice(0, 6);
  if (entries.length === 0) return `${title}: <i>no observed events</i>`;
  return `${title}\n${entries.map(([key, value]) => `  · ${key}: ${value}`).join("\n")}`;
}

export interface InsightSources {
  groups: RowClient | null;
  channels: RowClient | null;
  shield: RowClient | null;
  spam: RowClient | null;
  moderation: RowClient | null;
  forward: RowClient | null;
  journal: RowClient | null;
  support: RowClient | null;
  vault: RowClient | null;
  studio: RowClient | null;
  joinRequests: RowClient | null;
  configHistory: RowClient | null;
  warnings: RowClient | null;
}

export interface Overview {
  lines: string[];
  exact: boolean;
}

export async function overview(sources: InsightSources, range: Range): Promise<Overview> {
  const [groups, channels, shield, spam, moderation, forward, journal, support, vault, studio, joins, config, warnings] =
    await Promise.all([
      countRows(sources.groups, range),
      countRows(sources.channels, range),
      countRows(sources.shield, range),
      countRows(sources.spam, range),
      countRows(sources.moderation, range),
      countRows(sources.forward, range),
      countRows(sources.journal, range),
      countRows(sources.support, range),
      countRows(sources.vault, range),
      countRows(sources.studio, range),
      countRows(sources.joinRequests, range),
      countRows(sources.configHistory, range),
      countRows(sources.warnings, range),
    ]);
  const all = [groups, channels, shield, spam, moderation, forward, journal, support, vault, studio, joins, config, warnings];
  const exact = all.every((count) => count.coverage === "exact");
  return {
    exact,
    lines: [
      "<b>Communities</b>",
      renderCount("Registered groups", groups),
      renderCount("Registered channels", channels),
      "",
      "<b>Security</b>",
      renderCount("Shield transitions", shield),
      renderCount("Spam events", spam),
      renderCount("Moderation actions", moderation),
      renderCount("Warnings", warnings),
      "",
      "<b>Content and delivery</b>",
      renderCount("Forward events", forward),
      renderCount("Studio posts", studio),
      "",
      "<b>People</b>",
      renderCount("Join requests", joins),
      renderCount("Support tickets", support),
      "",
      "<b>Operations</b>",
      renderCount("Journal entries", journal),
      renderCount("Vault files", vault),
      renderCount("Config versions", config),
    ],
  };
}

/** One-line digest used by FLOW's insight_digest action. Never invents a number. */
export async function digest(sources: InsightSources, chatId: number, now = Date.now()): Promise<string> {
  const range = rangeFor("today", now);
  const [shield, moderation, support, vault] = await Promise.all([
    countRows(sources.shield, range, { chat_id: chatId }),
    countRows(sources.moderation, range, { chat_id: chatId }),
    countRows(sources.support, range),
    countRows(sources.vault, range, { tenant_chat_id: chatId }),
  ]);
  const part = (label: string, count: Count) =>
    count.coverage === "unavailable" ? `${label} n/a` : `${label} ${count.value}${count.coverage === "capped" ? "+" : ""}`;
  return `📊 ${part("shield", shield)} · ${part("moderation", moderation)} · ${part("tickets", support)} · ${part("files", vault)} <i>(last 24h)</i>`;
}

/** CSV export of the overview. Values are the same ones the report shows, including "+" caps. */
export function overviewCsv(range: Range, rows: Array<{ label: string; count: Count }>): string {
  const header = "metric,value,coverage,range";
  const body = rows.map((row) => `${row.label},${row.count.value},${row.count.coverage},${range.label}`);
  return [header, ...body].join("\n");
}
