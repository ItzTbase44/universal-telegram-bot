// NEXUS AI PRO — typed, server-controlled capability registry.
//
// The model never touches the database. It may only name a capability id from this registry, and
// the server validates the id, resolves the caller's authorized targets, runs an allowlisted
// read-only handler, and hands back a bounded fact block. Answers are composed from that block, so
// a model cannot invent a community name, a count or a statistic.
import type { BotDeps } from "../../types";

interface VaultRow {
  name: string;
  category: string;
  mime: string;
}

export interface ToolContext {
  deps: BotDeps;
  /** The caller's own words, used only to resolve which community they mean. */
  text?: string;
  userId: number;
  chatId: number | null;
  isOwner: boolean;
  isGroupStaff: boolean;
}

export interface ToolResult {
  ok: boolean;
  /** The exact fact lines the answer may use. Never contains private member data. */
  lines: string[];
  error: string;
}

export interface AiTool {
  id: string;
  engine: string;
  description: string;
  permission: string;
  scope: "global" | "community" | "self";
  risk: "read";
  readOnly: true;
  requiresConfirmation: false;
  /** Keywords across English, Bengali, Banglish and Arabic used for deterministic routing. */
  keywords: string[];
  run(ctx: ToolContext): Promise<ToolResult>;
}

function fail(error: string): ToolResult {
  return { ok: false, lines: [], error };
}

function ok(lines: string[]): ToolResult {
  return { ok: true, lines, error: "" };
}

async function rows(client: unknown, limit = 20): Promise<Array<Record<string, unknown>>> {
  const target = client as { filter?: (query: Record<string, unknown>, options?: { limit?: number }) => Promise<{ items?: Array<Record<string, unknown>> }> };
  if (!target?.filter) return [];
  try {
    const page = await target.filter({}, { limit });
    return page?.items ?? [];
  } catch {
    return [];
  }
}

/** Resolves a community by title fragment, numeric id or "this chat". */
export async function resolveCommunity(ctx: ToolContext, term: string): Promise<{ chatId: number; title: string; kind: "group" | "channel" } | null> {
  const needle = term.trim().toLowerCase();
  const groups = await ctx.deps.groups.listGroups(20).catch(() => []);
  const channels = await ctx.deps.channels.list(20).catch(() => []);
  const all = [
    ...groups.map((group) => ({ chatId: group.chatId, title: group.title, kind: "group" as const })),
    ...channels.map((channel) => ({ chatId: channel.chatId, title: channel.title, kind: "channel" as const })),
  ];
  if (all.length === 0) return null;
  if (/^\d+$/.test(needle)) {
    const byId = all.find((entry) => String(entry.chatId) === needle);
    if (byId) return byId;
  }
  if (needle === "" || /^(this|ei|এই|هذا)\b/.test(needle)) {
    const current = all.find((entry) => entry.chatId === ctx.chatId);
    if (current) return current;
    return all[0] ?? null;
  }
  const exact = all.find((entry) => entry.title.toLowerCase() === needle);
  if (exact) return exact;
  const partial = all.find((entry) => entry.title.toLowerCase().includes(needle) || needle.includes(entry.title.toLowerCase()));
  return partial ?? null;
}

export const AI_TOOLS: AiTool[] = [
  {
    id: "communities.list",
    engine: "COMMUNITY",
    description: "List the communities this bot administers, with status",
    permission: "communities.manage",
    scope: "global",
    risk: "read",
    readOnly: true,
    requiresConfirmation: false,
    keywords: ["group", "groups", "community", "communities", "গ্রুপ", "কমিউনিটি", "sob group", "somuho", "amar group", "sob", "dekhao", "قائمة المجموعات", "مجموعة"],
    run: async (ctx) => {
      const groups = await ctx.deps.groups.listGroups(10).catch(() => []);
      const channels = await ctx.deps.channels.list(10).catch(() => []);
      if (groups.length === 0 && channels.length === 0) {
        return ok(["No community is registered yet."]);
      }
      const lines = [`Registered groups: ${groups.length}`, `Registered channels: ${channels.length}`];
      for (const group of groups) {
        lines.push(`group: ${group.title} (id ${group.chatId}, status ${group.status})`);
      }
      for (const channel of channels) {
        lines.push(`channel: ${channel.title} (id ${channel.chatId}, status ${channel.status})`);
      }
      return ok(lines);
    },
  },
  {
    id: "community.detail",
    engine: "COMMUNITY",
    description: "Get one community's stored settings and status",
    permission: "communities.manage",
    scope: "community",
    risk: "read",
    readOnly: true,
    requiresConfirmation: false,
    keywords: ["detail", "details", "config", "settings", "তথ্য", "সেটিংস", "إعدادات"],
    run: async (ctx) => {
      const groups = await ctx.deps.groups.listGroups(20).catch(() => []);
      if (groups.length === 0) return ok(["No group is registered yet."]);
      const lines: string[] = [];
      for (const group of groups.slice(0, 5)) {
        lines.push(
          `group: ${group.title} (id ${group.chatId}) status ${group.status}, moderation ${group.moderationMode ?? "unknown"}, dry run ${group.dryRun ? "on" : "off"}, antispam ${group.antispamEnabled ? "on" : "off"}`,
        );
      }
      return ok(lines);
    },
  },
  {
    id: "community.permissions",
    engine: "COMMUNITY",
    description: "Report the bot's Telegram permissions per community",
    permission: "communities.manage",
    scope: "community",
    risk: "read",
    readOnly: true,
    requiresConfirmation: false,
    keywords: ["permission", "permissions", "অনুমতি", "صلاحية", "perm"],
    run: async (ctx) => {
      const rowsList = await rows(ctx.deps.analytics?.groups, 20);
      if (rowsList.length === 0) return ok(["No group permission record has been stored yet."]);
      return ok(
        rowsList.slice(0, 6).map((row) => {
          const okFlag = row.permissions_ok === true;
          return `group ${row.title ?? row.chat_id}: permissions ${okFlag ? "ok" : "missing"}${row.permissions_detail ? ` (${String(row.permissions_detail).slice(0, 120)})` : ""}`;
        }),
      );
    },
  },
  {
    id: "guard.shield",
    engine: "GUARD",
    description: "Read the stored Smart Shield state of a community",
    permission: "guard.manage",
    scope: "community",
    risk: "read",
    readOnly: true,
    requiresConfirmation: false,
    keywords: ["security", "shield", "smart shield", "নিরাপত্তা", "surokkha", "surakkha", "nirapotta", "أمن", "حماية"],
    run: async (ctx) => {
      const target = await resolveCommunity(ctx, ctx.text ?? "");
      if (!target) return ok(["No community is registered, so there is no shield state to read."]);
      const shield = await ctx.deps.shieldStore.get(target.chatId).catch(() => null);
      if (!shield) {
        return ok([`group: ${target.title} (id ${target.chatId})`, "shield: no shield state has been recorded yet"]);
      }
      return ok([
        `group: ${target.title} (id ${target.chatId})`,
        `shield level: ${shield.level}`,
        `previous level: ${shield.previousLevel ?? "none"}`,
        `evidence: ${shield.evidence || "none recorded"}`,
        `since: ${shield.since || "unknown"}`,
        `expires: ${shield.expiresAt || "no expiry stored"}`,
        `recovery: ${shield.recoveryStatus || "unknown"}`,
      ]);
    },
  },
  {
    id: "guard.incidents",
    engine: "GUARD",
    description: "Count recorded security incidents and spam events",
    permission: "guard.manage",
    scope: "community",
    risk: "read",
    readOnly: true,
    requiresConfirmation: false,
    keywords: ["incident", "incidents", "spam", "raid", "স্প্যাম", "حظر", "attack"],
    run: async (ctx) => {
      const events = await rows(ctx.deps.analytics?.spam, 50);
      const restrictions = await rows(ctx.deps.analytics?.moderation, 50);
      if (events.length === 0 && restrictions.length === 0) {
        return ok(["No security incident has been recorded since evidence collection began."]);
      }
      const recent = events.slice(0, 3).map((row) => `${row.rule ?? "rule"} on ${row.at ?? "unknown time"} (${row.action ?? "recorded"})`);
      return ok([
        `spam events sampled: ${events.length}`,
        `restrictions sampled: ${restrictions.length}`,
        ...recent.map((line) => `recent: ${line}`),
      ]);
    },
  },
  {
    id: "relay.rules",
    engine: "RELAY",
    description: "List forwarding rules and their state",
    permission: "relay.manage",
    scope: "global",
    risk: "read",
    readOnly: true,
    requiresConfirmation: false,
    keywords: ["forward", "forwarding", "relay", "rule", "rules", "ফরওয়ার্ড", "নিয়ম", "niyom", "koto", "koti", "تحويل", "قاعدة"],
    run: async (ctx) => {
      const all = await ctx.deps.forwardRoutes.all(50).catch(() => []);
      if (all.length === 0) return ok(["No forwarding rule exists yet. Rule count: 0"]);
      return ok([
        `forwarding rules: ${all.length}`,
        ...all.slice(0, 8).map((route) => `${route.routeId}: ${route.name} ${route.enabled ? "ENABLED" : "DISABLED"} ${route.sourceChatId} → ${route.destChatId}`),
      ]);
    },
  },
  {
    id: "relay.history",
    engine: "RELAY",
    description: "Recent forwarding deliveries for a rule",
    permission: "relay.manage",
    scope: "global",
    risk: "read",
    readOnly: true,
    requiresConfirmation: false,
    keywords: ["delivery", "deliveries", "failed delivery", "ডেলিভারি", "تسليم"],
    run: async (ctx) => {
      const all = await ctx.deps.forwardRoutes.all(10).catch(() => []);
      if (all.length === 0) return ok(["No forwarding rule exists, so there is no delivery history."]);
      const lines: string[] = [];
      for (const route of all.slice(0, 3)) {
        const counted = await ctx.deps.forwardEvents.count(route.routeId, 100).catch(() => ({ value: 0, exact: false }));
        const recent = await ctx.deps.forwardEvents.recent(route.routeId, 3).catch(() => []);
        lines.push(`${route.routeId}: ${counted.value} delivery records${counted.exact ? "" : " (capped sample)"}`);
        for (const event of recent) lines.push(`  ${route.routeId} ${event.status ?? "unknown"} at ${event.at ?? "?"}`);
      }
      return ok(lines);
    },
  },
  {
    id: "gate.requests",
    engine: "GATE",
    description: "List pending join requests and the approval policy",
    permission: "gate.manage",
    scope: "community",
    risk: "read",
    readOnly: true,
    requiresConfirmation: false,
    keywords: ["join request", "join requests", "pending", "approval", "জয়েন", "অনুমোদন", "طلب انضمام"],
    run: async (ctx) => {
      const target = await resolveCommunity(ctx, ctx.text ?? "");
      if (!target) return ok(["No community is registered, so there are no join requests."]);
      const snapshot = await ctx.deps.gate.snapshot(target.chatId, Date.now()).catch(() => null);
      if (!snapshot) return fail("join request store unavailable");
      return ok([
        `group: ${target.title} (id ${target.chatId})`,
        `approval policy: ${snapshot.policy}`,
        `pending requests: ${snapshot.requests.length}`,
        `approved recorded: ${snapshot.approved}`,
        `rejected recorded: ${snapshot.rejected}`,
        snapshot.stale > 0 ? `stale requests: ${snapshot.stale}` : "stale requests: 0",
      ]);
    },
  },
  {
    id: "flow.list",
    engine: "FLOW",
    description: "List automations and their state",
    permission: "flow.manage",
    scope: "global",
    risk: "read",
    readOnly: true,
    requiresConfirmation: false,
    keywords: ["workflow", "workflows", "automation", "automations", "flow", "অটোমেশন", "ওয়ার্কফ্লো", "أتمتة"],
    run: async (ctx) => {
      const all = await rows(ctx.deps.flow, 20);
      if (all.length === 0) return ok(["No automation exists yet. Automation count: 0"]);
      return ok([
        `automations: ${all.length}`,
        ...all.slice(0, 8).map((row) => `${row.name ?? "unnamed"}: ${row.state ?? row.status ?? "unknown"} (runs ${row.run_count ?? 0})`),
      ]);
    },
  },
  {
    id: "flow.history",
    engine: "FLOW",
    description: "Recent automation runs",
    permission: "flow.manage",
    scope: "global",
    risk: "read",
    readOnly: true,
    requiresConfirmation: false,
    keywords: ["run history", "execution history", "runs", "রান", "تشغيل"],
    run: async (ctx) => {
      const all = await rows(ctx.deps.flowRuns, 20);
      if (all.length === 0) return ok(["No automation run has been recorded yet."]);
      return ok([
        `recorded runs: ${all.length}`,
        ...all.slice(0, 6).map((row) => `${row.state ?? "unknown"} at ${row.at ?? "?"} trigger ${row.trigger ?? "?"}`),
      ]);
    },
  },
  {
    id: "studio.drafts",
    engine: "STUDIO",
    description: "List the caller's Studio drafts",
    permission: "studio.publish",
    scope: "self",
    risk: "read",
    readOnly: true,
    requiresConfirmation: false,
    keywords: ["draft", "drafts", "post", "ড্রাফট", "পোস্ট", "مسودة"],
    run: async (ctx) => {
      const all = await rows(ctx.deps.studio, 20);
      const mine = ctx.isOwner ? all : all.filter((row) => Number(row.actor_id) === ctx.userId);
      const drafts = mine.filter((row) => String(row.status ?? "DRAFT").toUpperCase() === "DRAFT");
      if (drafts.length === 0) return ok([`drafts: 0`, `published or other posts: ${mine.length}`]);
      return ok([
        `drafts: ${drafts.length}`,
        ...drafts.slice(0, 5).map((row) => `${row.title || "(untitled)"}: ${String(row.body ?? "").slice(0, 60)}`),
      ]);
    },
  },
  {
    id: "vault.files",
    engine: "VAULT",
    description: "List files stored for the current community",
    permission: "vault.manage",
    scope: "community",
    risk: "read",
    readOnly: true,
    requiresConfirmation: false,
    keywords: ["file", "files", "vault", "media", "ফাইল", "ملف"],
    run: async (ctx) => {
      const tenant = ctx.chatId ?? 0;
      if (!tenant) return fail("no community scope for file lookup");
      const files = await (ctx.deps.vault as unknown as { list?: (id: number, limit: number) => Promise<VaultRow[]> }).list?.(tenant, 10).catch(() => []) ?? [];
      if (files.length === 0) return ok([`files in this community: 0`]);
      return ok([
        `files in this community: ${files.length}`,
        ...files.slice(0, 6).map((file) => `${file.name} (${file.category}, ${file.mime})`),
      ]);
    },
  },
  {
    id: "insight.summary",
    engine: "INSIGHT",
    description: "Report observed analytics for a community",
    permission: "insight.view",
    scope: "community",
    risk: "read",
    readOnly: true,
    requiresConfirmation: false,
    keywords: ["analytics", "report", "reports", "stats", "statistics", "how many", "কতজন", "পরিসংখ্যান", "إحصاء", "member join", "joined", "member", "members", "koyjon", "koto jon", "সদস্য", "أعضاء", "ajke", "aj"],
    run: async (ctx) => {
      const target = await resolveCommunity(ctx, ctx.text ?? "");
      const chatId = target?.chatId ?? ctx.chatId ?? 0;
      if (!chatId) return fail("no community scope for analytics");
      const joins = await ctx.deps.systemEventsRead({ chatId, limit: 50 }).catch(() => []);
      const spam = await rows(ctx.deps.analytics?.spam, 50);
      return ok([
        `group: ${target?.title ?? chatId} (id ${chatId})`,
        `membership events sampled: ${joins.length}`,
        `spam events sampled: ${spam.length}`,
        joins.length === 0
          ? "membership history: no join has been observed since evidence collection began, so a join count is not available"
          : `membership history: ${joins.length} recent events sampled, older history is not covered`,
      ]);
    },
  },
  {
    id: "support.mine",
    engine: "SUPPORT",
    description: "List the caller's own support tickets",
    permission: "support.manage",
    scope: "self",
    risk: "read",
    readOnly: true,
    requiresConfirmation: false,
    keywords: ["ticket", "tickets", "support", "টিকেট", "সাপোর্ট", "tikect", "ticket dekhao", "تذكرة"],
    run: async (ctx) => {
      const all = await rows(ctx.deps.support, 30);
      // Strictly self-scoped: another user's ticket is never part of an AI answer, even for an owner.
      const visible = all.filter((row) => Number(row.user_id) === ctx.userId);
      if (visible.length === 0) return ok(["tickets visible to you: 0"]);
      return ok([
        `tickets visible to you: ${visible.length}`,
        ...visible.slice(0, 6).map((row) => `${row.subject ?? "(no subject)"} — ${row.status ?? "OPEN"} priority ${row.priority ?? "normal"}`),
      ]);
    },
  },
  {
    id: "account.me",
    engine: "COMMAND",
    description: "Report the caller's role, plan and entitlements",
    permission: "system.health",
    scope: "self",
    risk: "read",
    readOnly: true,
    requiresConfirmation: false,
    keywords: ["account", "my plan", "premium", "role", "আমার account", "প্রিমিয়াম", "حسابي"],
    run: async (ctx) => {
      const profile = await ctx.deps.users.get(ctx.userId).catch(() => null);
      return ok([
        `role: ${profile?.role ?? "STANDARD_USER"}`,
        `plan: ${profile?.plan ?? "FREE"}`,
        `permanent super owner: ${ctx.isOwner ? "yes" : "no"}`,
        `ai mode: ${profile?.aiMode ?? "assistant"}`,
      ]);
    },
  },
  {
    id: "system.health",
    engine: "CORE",
    description: "Report real runtime health evidence",
    permission: "system.health",
    scope: "global",
    risk: "read",
    readOnly: true,
    requiresConfirmation: false,
    keywords: ["health", "status", "working", "কাজ করছে", "সিস্টেম", "kaj korche", "kaj korchhe", "thikmoto", "thik ache", "cholche", "حالة النظام", "ping", "uptime"],
    run: async (ctx) => {
      const groups = await ctx.deps.groups.listGroups(20).catch(() => []);
      const counters = ctx.deps.counters;
      return ok([
        `build: ${ctx.deps.build.version} (${ctx.deps.build.sourceHash.slice(0, 12)})`,
        `registered groups: ${groups.length}`,
        `owner allowlist: ${ctx.deps.config.ownerIds.length}`,
        `webhook secret: ${ctx.deps.config.webhookSecret ? "configured" : "missing"}`,
        `updates received: ${counters?.received ?? 0}`,
        `updates ignored: ${counters?.ignored ?? 0}`,
        `handler failures: ${counters?.handlerFailures ?? 0}`,
        "durable claim store: entity-backed (TelegramUpdate)",
      ]);
    },
  },
];

export const TOOL_IDS = AI_TOOLS.map((tool) => tool.id);

export function findTool(id: string): AiTool | null {
  return AI_TOOLS.find((tool) => tool.id === id) ?? null;
}

/**
 * Deterministic routing. A language model is not asked which data to fetch: the keywords are part of
 * the registry, so retrieval cannot be talked out of happening by prompt injection.
 */
export function routeTools(text: string, limit = 2): AiTool[] {
  const needle = text.toLowerCase();
  const scored = AI_TOOLS.map((tool) => {
    let score = 0;
    for (const keyword of tool.keywords) {
      if (keyword.length > 2 && needle.includes(keyword)) score += keyword.length;
    }
    return { tool, score };
  })
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score);
  return scored.slice(0, limit).map((entry) => entry.tool);
}

/** Runs the selected tools and returns one bounded fact block. */
export async function retrieve(ctx: ToolContext, text: string): Promise<{ tools: string[]; lines: string[]; ok: boolean }> {
  const selected = routeTools(text);
  if (selected.length === 0) return { tools: [], lines: [], ok: false };
  const lines: string[] = [];
  const used: string[] = [];
  for (const tool of selected) {
    const result = await tool.run(ctx).catch(() => fail("handler error"));
    if (result.ok) {
      used.push(tool.id);
      lines.push(...result.lines);
    }
  }
  return { tools: used, lines, ok: used.length > 0 };
}

const DIGITS = /[0-9]+/g;

/**
 * Factual validation: every number in a model answer must exist in the retrieved facts. A number the
 * server did not retrieve is a fabrication, and the deterministic answer replaces the model text.
 */
export function validateAgainstFacts(answer: string, facts: string[]): { ok: boolean; invented: string[] } {
  const known = new Set((facts.join(" ").match(DIGITS) ?? []).map((value) => value.replace(/^0+(?=\d)/, "")));
  const invented = [...new Set(answer.match(DIGITS) ?? [])]
    .map((value) => value.replace(/^0+(?=\d)/, ""))
    .filter((value) => !known.has(value));
  return { ok: invented.length === 0, invented };
}
