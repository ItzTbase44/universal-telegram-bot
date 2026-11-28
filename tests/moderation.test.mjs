// Phase 4 tests. Every Telegram interaction goes through a fake API, so no real member
// is ever moderated and no fake response is treated as a real delivery.
import { planAction, idempotencyKey } from "./.plan.mjs";
import { parseDuration, expiryFrom, isExpired, untilSeconds, humanDuration } from "./.duration.mjs";
import { executeModeration, sweepExpired } from "./.executor.mjs";

let pass = 0, fail = 0;
const check = (n, c, d = "") => { if (c) { pass++; console.log(`  PASS ${n}`); } else { fail++; console.log(`  FAIL ${n} ${d}`); } };

const BOT = 111, OWNER = 999, ADMIN = 222, MEMBER = 333;
const ctxBase = { groupRegistered: true, moderationMode: "active", optIn: true, botCanRestrict: true, botCanDelete: true, force: false };
const actor = (over = {}) => ({ id: ADMIN, isOwner: false, isGroupAdmin: true, ...over });
const target = (over = {}) => ({ id: MEMBER, isBot: false, isOwner: false, isGroupAdmin: false, ...over });

console.log("decision matrix");
{
  const p = (a, ac, tg, cx) => planAction(a, ac, tg, { ...ctxBase, ...cx });
  check("non-staff actor denied", p("ban", actor({ isGroupAdmin: false }), target(), {}).decision === "deny");
  check("self target denied", p("ban", actor({ id: MEMBER }), target(), {}).decision === "deny");
  check("bot target denied", p("ban", actor(), target({ isBot: true }), {}).decision === "deny");
  check("owner target denied", p("ban", actor(), target({ isOwner: true }), {}).decision === "deny");
  check("admin target denied", p("ban", actor(), target({ isGroupAdmin: true }), {}).decision === "deny");
  check("owner override can reach an admin",
    p("ban", actor({ isOwner: true }), target({ isGroupAdmin: true }), { force: true }).decision === "allow");
  check("override without force still denied",
    p("ban", actor({ isOwner: true }), target({ isGroupAdmin: true }), {}).decision === "deny");
  check("unverified target denied", p("ban", actor(), target({ isGroupAdmin: null }), {}).decision === "deny");
  check("unregistered group denied", p("ban", actor(), target(), { groupRegistered: false }).decision === "deny");
  check("mode off denied", p("ban", actor(), target(), { moderationMode: "off" }).decision === "deny");
  check("missing opt-in denied", p("ban", actor(), target(), { optIn: false }).decision === "deny");
  check("missing restrict permission denied", p("mute", actor(), target(), { botCanRestrict: false }).decision === "deny");
  check("missing delete permission denied", p("delete", actor(), target(), { botCanDelete: false }).decision === "deny");
  check("dry mode yields dry", p("ban", actor(), target(), { moderationMode: "dry" }).decision === "dry");
  check("fully permitted yields allow", p("ban", actor(), target(), {}).decision === "allow");
  check("unban also needs restrict permission", p("unban", actor(), target(), { botCanRestrict: false }).decision === "deny");
}

console.log("idempotency key");
check("key is stable", idempotencyKey(-1, 5, "ban", 42) === idempotencyKey(-1, 5, "ban", 42));
check("key varies by action", idempotencyKey(-1, 5, "ban", 42) !== idempotencyKey(-1, 5, "mute", 42));
check("key varies by update", idempotencyKey(-1, 5, "ban", 42) !== idempotencyKey(-1, 5, "ban", 43));

console.log("durations");
check("minutes", parseDuration("30m") === 30);
check("hours", parseDuration("2h") === 120);
check("days", parseDuration("1d") === 1440);
check("bare number is minutes", parseDuration("45") === 45);
check("zero is permanent", parseDuration("0") === 0);
check("garbage rejected", parseDuration("soon") === null);
check("negative rejected", parseDuration("-5") === null);
check("absurd length rejected", parseDuration("999999d") === null);
check("permanent has no expiry", expiryFrom(0) === "");
check("expiry is in the future", Date.parse(expiryFrom(60)) > Date.now());
check("expired detection", isExpired(new Date(Date.now() - 1000).toISOString()) === true);
check("future is not expired", isExpired(new Date(Date.now() + 60000).toISOString()) === false);
check("permanent never expires", isExpired("") === false);
check("permanent until is zero", untilSeconds(0) === 0);
check("duration labels", humanDuration(0) === "permanent" && humanDuration(30) === "30m" && humanDuration(120) === "2h");

function fakeApi(over = {}) {
  const calls = [];
  return {
    calls,
    async getChatMember(chatId, userId) {
      if (over.failVerify) throw new Error("telegram down");
      if (userId === BOT) return { status: "administrator", canRestrict: over.canRestrict !== false, canDelete: over.canDelete !== false };
      if (userId === OWNER) return { status: "creator" };
      if (userId === ADMIN) return { status: "administrator" };
      return { status: "member", isBot: false };
    },
    async banChatMember(...a) { calls.push(["ban", ...a]); if (over.banFails) throw new Error("CHAT_ADMIN_REQUIRED"); },
    async unbanChatMember(...a) { calls.push(["unban", ...a]); },
    async restrictChatMember(...a) { calls.push(["restrict", ...a]); if (over.restrictFails) throw new Error("nope"); },
    async deleteMessage(...a) { calls.push(["delete", ...a]); },
  };
}

function fakeDeps(group, rows = []) {
  const events = [];
  return {
    events,
    // `rows` is the restriction table; `restrictions` is the repository. Keeping them
    // separate matters: the earlier version shadowed one with the other.
    rows,
    groups: { getGroupForAction: async () => group },
    restrictions: {
      create: async (e) => { rows.push({ id: `r${rows.length + 1}`, ...e, status: "active" }); return `r${rows.length}`; },
      active: async () => rows.find((r) => r.status === "active") ?? null,
      close: async (id, status) => { const r = rows.find((x) => x.id === id); if (r) r.status = status; return true; },
      dueForExpiry: async () => rows.filter((r) => r.status === "active" && r.expiresAt && Date.parse(r.expiresAt) <= Date.now()),
    },
    moderationLog: {
      alreadyDone: async (k) => events.some((e) => e.idempotencyKey === k && e.outcome === "allowed"),
      record: async (e) => { events.push(e); return "e1"; },
      recent: async () => events,
    },
    ownerIds: [OWNER],
    log: { info() {}, warn() {}, error() {} },
  };
}

const group = (over = {}) => ({
  moderationMode: "active", enforcementEnabled: true, permissionsOk: true, warnAction: "none",
  ...over,
});
const intent = (over = {}) => ({
  chatId: -100, botId: BOT, actorId: ADMIN, targetId: MEMBER, action: "ban",
  durationMinutes: 60, reason: "test", updateId: 1000, messageId: 50, force: false, ...over,
});

console.log("executor");
{
  const api = fakeApi(); const deps = fakeDeps(group());
  const r = await executeModeration(api, deps, intent());
  check("allowed action calls Telegram", r.outcome === "allowed" && r.telegramOk === true);
  check("ban was the call made", api.calls[0]?.[0] === "ban");
  check("event recorded as allowed with telegram_ok", deps.events[0]?.outcome === "allowed" && deps.events[0]?.telegramOk === true);
  check("restriction row created for a ban", deps.rows.length === 1 && deps.rows[0].kind === "ban");
}
{
  const api = fakeApi(); const deps = fakeDeps(group({ moderationMode: "dry" }));
  const r = await executeModeration(api, deps, intent({ updateId: 1001 }));
  check("dry run makes no Telegram call", api.calls.length === 0, JSON.stringify(api.calls));
  check("dry run is not reported as delivered", r.outcome === "dry" && r.telegramOk === false);
  check("dry run never records telegram_ok", deps.events[0]?.telegramOk === false);
  check("dry run creates no restriction", deps.rows.length === 0);
}
{
  const api = fakeApi(); const deps = fakeDeps(group({ enforcementEnabled: false }));
  const r = await executeModeration(api, deps, intent({ updateId: 1002 }));
  check("missing opt-in blocks the action", r.outcome === "denied" && api.calls.length === 0);
  check("refusal is recorded", deps.events[0]?.outcome === "denied");
}
{
  const api = fakeApi(); const deps = fakeDeps(group());
  await executeModeration(api, deps, intent({ updateId: 1003 }));
  const before = api.calls.length;
  const again = await executeModeration(api, deps, intent({ updateId: 1003 }));
  check("repeat of the same update is a duplicate", again.outcome === "duplicate");
  check("duplicate makes no extra Telegram call", api.calls.length === before);
}
{
  const api = fakeApi({ banFails: true }); const deps = fakeDeps(group());
  const r = await executeModeration(api, deps, intent({ updateId: 1004 }));
  check("Telegram failure is an error, not success", r.outcome === "error" && r.telegramOk === false);
  check("failure records telegram_ok false", deps.events[0]?.outcome === "error" && deps.events[0]?.telegramOk === false);
  check("failure creates no restriction", deps.rows.length === 0);
}
{
  const api = fakeApi({ failVerify: true }); const deps = fakeDeps(group());
  const r = await executeModeration(api, deps, intent({ updateId: 1005 }));
  check("verification failure fails closed", r.outcome === "denied" && api.calls.length === 0);
}
{
  const api = fakeApi(); const deps = fakeDeps(group());
  const r = await executeModeration(api, deps, intent({ action: "ban", targetId: OWNER, updateId: 1006 }));
  check("owner cannot be banned", r.outcome === "denied" && api.calls.length === 0);
}
{
  const api = fakeApi(); const deps = fakeDeps(group());
  const r = await executeModeration(api, deps, intent({ action: "ban", targetId: BOT, updateId: 1007 }));
  check("the bot cannot be banned", r.outcome === "denied" && api.calls.length === 0);
}
{
  const api = fakeApi(); const deps = fakeDeps(group());
  const r = await executeModeration(api, deps, intent({ action: "delete", updateId: 1008 }));
  check("delete calls deleteMessage", r.outcome === "allowed" && api.calls[0]?.[0] === "delete");
}
{
  const api = fakeApi(); const deps = fakeDeps(group());
  await executeModeration(api, deps, intent({ action: "kick", updateId: 1009 }));
  check("kick bans then unbans", api.calls[0]?.[0] === "ban" && api.calls[1]?.[0] === "unban");
}

console.log("concurrency");
{
  const api = fakeApi(); const deps = fakeDeps(group());
  const results = await Promise.all([
    executeModeration(api, deps, intent({ updateId: 2000 })),
    executeModeration(api, deps, intent({ updateId: 2000 })),
  ]);
  const allowed = results.filter((r) => r.outcome === "allowed").length;
  check("two simultaneous identical actions execute once", allowed === 1, JSON.stringify(results.map((r) => r.outcome)));
  check("exactly one Telegram call", api.calls.length === 1, String(api.calls.length));
}
{
  const api = fakeApi(); const deps = fakeDeps(group());
  const results = await Promise.all(
    [3001, 3002, 3003, 3004, 3005].map((updateId) => executeModeration(api, deps, intent({ updateId }))),
  );
  check("distinct updates all execute", results.every((r) => r.outcome === "allowed"));
  check("one Telegram call per distinct update", api.calls.length === 5);
}

console.log("expiry recovery");
{
  const api = fakeApi();
  const restrictions = [
    { id: "r1", chatId: -100, userId: 501, kind: "mute", status: "active", expiresAt: new Date(Date.now() - 60000).toISOString() },
    { id: "r2", chatId: -100, userId: 502, kind: "ban", status: "active", expiresAt: new Date(Date.now() + 600000).toISOString() },
    { id: "r3", chatId: -100, userId: 503, kind: "mute", status: "active", expiresAt: "" },
  ];
  const deps = fakeDeps(group(), restrictions);
  const result = await sweepExpired(api, deps);
  check("only the due restriction is lifted", result.lifted === 1, JSON.stringify(result));
  check("future restriction untouched", restrictions[1].status === "active");
  check("permanent restriction untouched", restrictions[2].status === "active");
  check("mute was lifted with the right call", api.calls[0]?.[0] === "restrict" && api.calls[0]?.[2] === 501);
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
