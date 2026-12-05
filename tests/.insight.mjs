// src/lib/insight.ts
var LISTING_CAP = 100;
function parseRangeKey(value) {
  const raw = String(value ?? "").toLowerCase();
  return raw === "7d" || raw === "30d" || raw === "all" ? raw : "today";
}
function rangeFor(key, now = Date.now()) {
  const label = key === "today" ? "today" : key === "7d" ? "last 7 days" : key === "30d" ? "last 30 days" : "all stored history";
  if (key === "all") return { key, label, since: null };
  const hours = key === "today" ? 24 : key === "7d" ? 24 * 7 : 24 * 30;
  return { key, label, since: new Date(now - hours * 36e5).toISOString() };
}
function stampOf(row) {
  for (const field of ["at", "created_date", "applied_at", "published_at", "synced_at", "updated_at"]) {
    const value = row[field];
    if (typeof value === "string" && value.length >= 10) return value;
  }
  return "";
}
function withinRange(row, range) {
  if (!range.since) return true;
  const stamp = stampOf(row);
  if (stamp === "") return false;
  return stamp >= range.since;
}
async function countRows(client, range, query = {}) {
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
function renderCount(label, count) {
  if (count.coverage === "unavailable") return `${label}: <i>unavailable</i>`;
  if (count.coverage === "capped") return `${label}: ${count.value}+ <i>(listing capped, more may exist)</i>`;
  return `${label}: ${count.value}`;
}
function groupByField(rows, field) {
  const out = {};
  for (const row of rows) {
    const key = String(row[field] ?? "unknown");
    out[key] = (out[key] ?? 0) + 1;
  }
  return out;
}
function renderBreakdown(title, buckets) {
  const entries = Object.entries(buckets).sort((a, b) => b[1] - a[1]).slice(0, 6);
  if (entries.length === 0) return `${title}: <i>no observed events</i>`;
  return `${title}
${entries.map(([key, value]) => `  \xB7 ${key}: ${value}`).join("\n")}`;
}
async function overview(sources, range) {
  const [groups, channels, shield, spam, moderation, forward, journal, support, vault, studio, joins, config, warnings] = await Promise.all([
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
    countRows(sources.warnings, range)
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
      renderCount("Config versions", config)
    ]
  };
}
async function digest(sources, chatId, now = Date.now()) {
  const range = rangeFor("today", now);
  const [shield, moderation, support, vault] = await Promise.all([
    countRows(sources.shield, range, { chat_id: chatId }),
    countRows(sources.moderation, range, { chat_id: chatId }),
    countRows(sources.support, range),
    countRows(sources.vault, range, { tenant_chat_id: chatId })
  ]);
  const part = (label, count) => count.coverage === "unavailable" ? `${label} n/a` : `${label} ${count.value}${count.coverage === "capped" ? "+" : ""}`;
  return `\u{1F4CA} ${part("shield", shield)} \xB7 ${part("moderation", moderation)} \xB7 ${part("tickets", support)} \xB7 ${part("files", vault)} <i>(last 24h)</i>`;
}
function overviewCsv(range, rows) {
  const header = "metric,value,coverage,range";
  const body = rows.map((row) => `${row.label},${row.count.value},${row.count.coverage},${range.label}`);
  return [header, ...body].join("\n");
}
export {
  LISTING_CAP,
  countRows,
  digest,
  groupByField,
  overview,
  overviewCsv,
  parseRangeKey,
  rangeFor,
  renderBreakdown,
  renderCount,
  withinRange
};
