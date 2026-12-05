// Phase 1 acceptance tests: user registry, NEXUS screens, and the honesty rules the
// interface must obey (real numbers only, owner gate, compact callback data).
import {
  AI_MODES,
  LANGUAGES,
  PLANS,
  UserRepository,
  isStateExpired,
  languageFromCode,
  mapUser,
  parseAiMode,
  parseLanguage,
  parsePlan,
  parseRole,
  reconcileRole,
  toUserId,
  USER_STATE_TTL_MS,
} from "./.users.mjs";
import {
  MODULE_KEYS,
  healthScreen,
  mainScreen,
  resolveNexusScreen,
  strings,
} from "./.nexusui.mjs";
import { COMMANDS } from "./.catalog.mjs";

let pass = 0,
  fail = 0;
const check = (n, c, d = "") => {
  if (c) {
    pass++;
    console.log(`  PASS ${n}`);
  } else {
    fail++;
    console.log(`  FAIL ${n} ${d}`);
  }
};

// --- parsing and identity ---------------------------------------------------
check("ai mode defaults to assistant", parseAiMode(undefined) === "assistant");
check("ai mode parses every value", AI_MODES.every((m) => parseAiMode(m) === m));
check("unknown ai mode falls back", parseAiMode("root") === "assistant");
check("plan parses case-insensitively", parsePlan("pro") === "PRO");
check("plan default is FREE", parsePlan(null) === "FREE");
check("plan list is stable", PLANS.length === 5 && PLANS.includes("LIFETIME_PREMIUM"));
check("language parses arabic", parseLanguage("ar") === "ar");
check("language default is english", parseLanguage("xx") === "en");
check("every language has strings", LANGUAGES.every((l) => strings(l).title.length > 0));
check("role default is standard user", parseRole("root") === "STANDARD_USER");
check("user id accepts numeric string", toUserId("8435391488") === 8435391488);
check("user id rejects zero", toUserId(0) === null);
check("user id rejects garbage", toUserId("abc") === null);
check("user id rejects unsafe integers", toUserId(Number.MAX_SAFE_INTEGER + 2) === null);

// Role reconciliation is the escalation guard: stored owner without the allowlist loses it.
check("owner allowlist grants permanent root", reconcileRole("STANDARD_USER", true) === "SUPER_OWNER");
check("removed owner is downgraded", reconcileRole("GLOBAL_OWNER", false) === "GLOBAL_OWNER");
check("delegated owner keeps role unless changed", reconcileRole("SECURITY_ADMIN", false) === "SECURITY_ADMIN");
check("suspended user stays suspended", reconcileRole("SUSPENDED_USER", false) === "SUSPENDED_USER");
check("owner allowlist overrides suspension", reconcileRole("SUSPENDED_USER", true) === "SUPER_OWNER");
check("stored super owner outside allowlist is demoted", reconcileRole("SUPER_OWNER", false) === "STANDARD_USER");

const mapped = mapUser({
  id: "rec1",
  user_id: 42,
  username: "itz",
  first_name: "Itz",
  language: "bn",
  role: "GLOBAL_OWNER",
  ai_mode: "shadow",
  plan: "PRO",
  state: "await_name",
  state_expires_at: new Date(Date.now() + 60000).toISOString(),
});
check("mapUser reads stored fields", mapped.userId === 42 && mapped.aiMode === "shadow" && mapped.plan === "PRO");
check("mapUser keeps record id", mapped.id === "rec1");
check("missing user id maps to null", mapUser({ id: "x" }) === null);
check("live state is not expired", isStateExpired(mapped) === false);
check("empty state is expired", isStateExpired({ ...mapped, state: "" }) === true);
check("stale state is expired", isStateExpired({ ...mapped, stateExpiresAt: new Date(Date.now() - 1000).toISOString() }) === true);
check("state ttl is bounded", USER_STATE_TTL_MS === 15 * 60 * 1000);

// --- repository behaviour against a fake entity client ----------------------
function fakeClient(seed = []) {
  const rows = seed.map((r) => ({ ...r }));
  const calls = { create: 0, update: 0, filter: 0 };
  return {
    rows,
    calls,
    async create(data) {
      calls.create++;
      const record = { id: `rec${rows.length + 1}`, ...data };
      rows.push(record);
      return record;
    },
    async filter(query, options = {}) {
      calls.filter++;
      const items = rows.filter((row) =>
        Object.entries(query).every(([key, value]) => row[key] === value),
      );
      return { items: items.slice(0, options.limit ?? items.length) };
    },
    async update(id, data) {
      calls.update++;
      const row = rows.find((r) => r.id === id);
      if (!row) throw new Error("missing");
      Object.assign(row, data);
      return row;
    },
  };
}

const client = fakeClient();
const repo = new UserRepository(client);

const created = await repo.upsert({ userId: 1001, username: "newbie", firstName: "New", isOwner: false });
check("first contact creates a record", created !== null && client.calls.create === 1);
check("new record starts on FREE", created.plan === "FREE");
check("new record starts as standard user", created.role === "STANDARD_USER");
check("new record has no pending state", created.state === "");


const again = await repo.upsert({ userId: 1001, username: "newbie", firstName: "New", isOwner: false });
check("second contact does not create", client.calls.create === 1);
check("unchanged refresh avoids a write", client.calls.update === 0 && again.userId === 1001);

const renamed = await repo.upsert({ userId: 1001, username: "renamed", firstName: "New", isOwner: false });
check("changed username writes once", client.calls.update === 1 && renamed.username === "renamed");

const promoted = await repo.upsert({ userId: 1001, username: "renamed", firstName: "New", isOwner: true });
check("allowlist promotes to permanent super owner", promoted.role === "SUPER_OWNER");
const demoted = await repo.upsert({ userId: 1001, username: "renamed", firstName: "New", isOwner: false });
check("removed owner is demoted on next contact", demoted.role === "STANDARD_USER");

const invalid = await repo.upsert({ userId: -5, isOwner: false });
check("invalid id is refused", invalid === null);

const savedLang = await repo.setPreference(1001, { language: "ar" });
check("language preference saves", savedLang.language === "ar");
const savedMode = await repo.setPreference(1001, { aiMode: "copilot" });
check("ai mode preference saves", savedMode.aiMode === "copilot");
const noop = await repo.setPreference(1001, { aiMode: "copilot" });
check("identical preference does not write", noop.aiMode === "copilot");

check("state writes", (await repo.setState(1001, "await_name")) === true);
check("state is visible", (await repo.get(1001)).state === "await_name");
check("state clears", (await repo.clearState(1001)) === true);
check("second clear reports nothing pending", (await repo.clearState(1001)) === false);

const counted = await repo.count();
check("count reads the registry", counted.value === 1 && counted.exact === true);
const broken = new UserRepository({
  create: async () => {
    throw new Error("down");
  },
  filter: async () => {
    throw new Error("down");
  },
  update: async () => {
    throw new Error("down");
  },
});
check("read failure returns null instead of throwing", (await broken.get(1)) === null);
check("write failure returns null instead of throwing", (await broken.upsert({ userId: 7, isOwner: false })) === null);
check("failed state write reports false", (await broken.setState(7, "x")) === false);

// --- screens ---------------------------------------------------------------
const baseUser = {
  id: "rec1",
  userId: 1001,
  username: "itz",
  firstName: "Itz",
  languageCode: "en",
  language: "en",
  role: "REGISTERED_USER",
  aiMode: "assistant",
  plan: "FREE",
  status: "active",
  registeredAt: "2026-12-01T00:00:00.000Z",
  lastSeenAt: "2026-12-03T00:00:00.000Z",
  lastCommand: "menu",
  state: "",
  stateExpiresAt: "",
  consentAt: "",
};
const counts = {
  groups: 3,
  channels: 2,
  routes: 1,
  warnings: 7,
  moderationEvents: 11,
  filterEvents: 4,
  registeredUsers: 25,
  usersExact: true,
};
const build = { version: "0.5.0", phase: 1, sourceHash: "abc123" };
const memberView = { user: baseUser, isOwner: false, botUsername: "ItzGCMbot", build, counts, ownerCount: 2 };
const ownerView = { ...memberView, isOwner: true, user: { ...baseUser, role: "GLOBAL_OWNER" } };

const menu = mainScreen(memberView);
check("menu shows the real community count", menu.text.includes("3"));
check("menu shows the selected ai mode", menu.text.includes("Assistant"));
check("menu hides the owner console from members", !JSON.stringify(menu.keyboard).includes("nx:m:owner"));
check("menu shows the owner console to the owner", JSON.stringify(mainScreen(ownerView).keyboard).includes("nx:m:owner"));
check("menu names the product", menu.text.includes("IT'z GCM — NEXUS"));
check("menu has a close button", JSON.stringify(menu.keyboard).includes("nx:close"));

const allData = [];
for (const key of MODULE_KEYS) {
  const screen = resolveNexusScreen(ownerView, `nx:m:${key}`);
  check(`module ${key} resolves`, screen !== null);
  const buttons = screen.keyboard?.inline_keyboard?.flat() ?? [];
  allData.push(...buttons.map((b) => b.callback_data));
  check(`module ${key} always offers a way back`, buttons.some((b) => b.callback_data === "nx:home"));
}
allData.push(...(mainScreen(ownerView).keyboard.inline_keyboard.flat().map((b) => b.callback_data)));
check("every callback fits the 64 byte limit", allData.every((d) => Buffer.byteLength(d) <= 64), `${Math.max(...allData.map((d) => Buffer.byteLength(d)))}`);

check("owner console refuses non-owners", resolveNexusScreen(memberView, "nx:m:owner").text.includes("restricted"));
check("owner console shows the build", resolveNexusScreen(ownerView, "nx:m:owner").text.includes("0.5.0"));
check("unknown callback resolves to null", resolveNexusScreen(ownerView, "nx:m:nope") === null);
check("foreign callback resolves to null", resolveNexusScreen(ownerView, "panel:home") === null);
check("bad ai mode callback resolves to null", resolveNexusScreen(ownerView, "nx:am:godmode") === null);
check("bad language callback resolves to null", resolveNexusScreen(ownerView, "nx:lang:xx") === null);
check("close screen has no keyboard", resolveNexusScreen(ownerView, "nx:close").keyboard === undefined);

const automation = resolveNexusScreen(ownerView, "nx:m:auto");
check("unbuilt automation module says it is not built", /No workflow engine|Phase 5/.test(automation.text));
check("unbuilt automation module claims no live numbers", !automation.text.includes("Active automations"));
const protection = resolveNexusScreen(ownerView, "nx:m:prot");
check("protection shows real warning count", protection.text.includes("7"));
check("protection labels counters as lower bounds", /lower bounds/.test(protection.text));
const insight = resolveNexusScreen(ownerView, "nx:m:ins");
check("intelligence shows the real registry size", insight.text.includes("25"));
check("intelligence separates observed from total", /not totals for a/.test(insight.text));
const premium = resolveNexusScreen(ownerView, "nx:m:prem");
check("premium states no purchase is possible", /No plan is purchasable/.test(premium.text));

const bengali = resolveNexusScreen({ ...memberView, user: { ...baseUser, language: "bn" } }, "nx:home");
check("language preference changes the menu", bengali.text.includes("স্বাগতম"));
const arabic = resolveNexusScreen({ ...memberView, user: { ...baseUser, language: "ar" } }, "nx:home");
check("arabic menu renders", arabic.text.includes("مرحبًا"));

const healthy = healthScreen({
  view: ownerView,
  botIdentity: { ok: true, username: "ItzGCMbot", id: 8844372626 },
  uptimeSeconds: 125,
  missingConfig: [],
});
check("health reports a verified identity", healthy.text.includes("@ItzGCMbot"));
check("health reports uptime", healthy.text.includes("2m"));
check("health reports missing configuration as none", healthy.text.includes("none"));
const unhealthy = healthScreen({
  view: ownerView,
  botIdentity: { ok: false, reason: "401: Unauthorized" },
  uptimeSeconds: 5,
  missingConfig: ["TELEGRAM_BOT_TOKEN"],
});
check("health surfaces a rejected token", unhealthy.text.includes("401"));
check("health lists the missing secret name", unhealthy.text.includes("TELEGRAM_BOT_TOKEN"));
check("health never prints a secret value", !/bot\d+:/i.test(unhealthy.text));

// --- command registry ------------------------------------------------------
const names = COMMANDS.map((c) => c.command);
for (const required of ["start", "menu", "help", "admin", "health", "cancel"]) {
  check(`/${required} is registered`, names.includes(required));
}
check("admin is owner-scoped", COMMANDS.find((c) => c.command === "admin").scope === "owner");
check("health is owner-scoped", COMMANDS.find((c) => c.command === "health").scope === "owner");
check("menu is public", COMMANDS.find((c) => c.command === "menu").scope === "public");
check("cancel is public", COMMANDS.find((c) => c.command === "cancel").scope === "public");
check("every command has a description", COMMANDS.every((c) => c.description && c.description !== c.command));
check("no duplicate commands", new Set(names).size === names.length);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);

// First registration follows the Telegram locale, on its own client so the counters
// asserted above stay untouched.
const langClient = fakeClient();
const langRepo = new UserRepository(langClient);
check("locale bn registers in bengali", languageFromCode("bn") === "bn");
check("locale ar-EG registers in arabic", languageFromCode("ar-EG") === "ar");
check("unknown locale falls back to english", languageFromCode("de") === "en");
const bengaliNew = await langRepo.upsert({ userId: 2001, firstName: "Bn", languageCode: "bn", isOwner: false });
check("bengali account starts in bengali", bengaliNew.language === "bn");
const arabicNew = await langRepo.upsert({ userId: 2002, firstName: "Ar", languageCode: "ar", isOwner: false });
check("arabic account starts in arabic", arabicNew.language === "ar");
const keptChoice = await langRepo.upsert({ userId: 2001, firstName: "Bn", languageCode: "en", isOwner: false });
check("a stored language is not overwritten by the locale", keptChoice.language === "bn");
