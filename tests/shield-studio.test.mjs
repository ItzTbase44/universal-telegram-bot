// Smart Shield persistence and Studio post lifecycle: pure logic, no network.
import {
  transitionShield, effectiveLevel, isExpired, parseLevel, mapShield, ShieldStore, isShieldLevel,
} from "./.shield-store.mjs";
import { StudioRepository, parseStudioStatus, mapPost } from "./.studio.mjs";

let pass = 0, fail = 0;
function check(name, ok, extra) {
  if (ok) { pass += 1; console.log("  PASS " + name); }
  else { fail += 1; console.log("  FAIL " + name, extra ?? ""); }
}
const now = Date.parse("2026-12-05T10:00:00.000Z");

console.log("shield");
check("levels parse", ["NORMAL", "ELEVATED", "CRITICAL", "CUSTOM"].every(isShieldLevel));
check("unknown level is not accepted", !isShieldLevel("PANIC"));
check("unknown falls back to NORMAL", parseLevel("PANIC") === "NORMAL");

const first = transitionShield(null, { level: "ELEVATED", evidence: "12 joins in 60s", policy: "raid", actorId: 8435391488 }, now);
check("first transition has no previous", first.previousLevel === null);
check("level recorded", first.level === "ELEVATED");
check("evidence recorded", first.evidence === "12 joins in 60s");
check("actor recorded", first.actorId === 8435391488);
check("expiry set for elevated", first.expiresAt === "2026-12-05T11:00:00.000Z");
check("recovery armed", first.recoveryStatus === "armed");

const second = transitionShield({ ...first, chatId: -100 }, { level: "CRITICAL", evidence: "raid", policy: "raid", actorId: 8435391488 }, now + 1000);
check("previous level preserved", second.previousLevel === "ELEVATED");
check("chat id preserved", second.chatId === -100);

check("not expired inside window", !isExpired(first, now + 59 * 60_000));
check("expired after window", isExpired(first, now + 61 * 60_000));
check("expired shield reads NORMAL", effectiveLevel(first, now + 61 * 60_000) === "NORMAL");
check("live shield reads its level", effectiveLevel(first, now + 1000) === "ELEVATED");
check("no record reads NORMAL", effectiveLevel(null) === "NORMAL");

const reset = transitionShield(first, { level: "NORMAL", evidence: "manual reset", policy: "manual", actorId: 1 }, now);
check("normal has no expiry", reset.expiresAt === "");
check("normal marks reset", reset.recoveryStatus === "reset");

const mapped = mapShield({ chat_id: -100, level: "CUSTOM", previous_level: "NORMAL", evidence: "e", policy: "p", actor_id: 5, since: "s", expires_at: "", recovery_status: "armed" });
check("map reads fields", mapped.chatId === -100 && mapped.level === "CUSTOM" && mapped.actorId === 5);

// store writes through a fake client
const rows = [];
const fake = {
  filter: async (q) => ({ items: rows.filter((r) => r.chat_id === q.chat_id) }),
  create: async (data) => { const row = { ...data, id: "r" + (rows.length + 1) }; rows.push(row); return row; },
  update: async (id, data) => { const row = rows.find((r) => r.id === id); Object.assign(row, data); return row; },
};
const store = new ShieldStore(fake);
check("store applies a new state", (await store.apply({ ...first, chatId: -100 })).ok === true);
check("store reads it back", (await store.get(-100)).level === "ELEVATED");
check("store verifies", await store.verify(-100, "ELEVATED"));
await store.apply({ ...second, chatId: -100 });
check("second apply updates in place", rows.length === 1);
check("store holds the newest level", (await store.get(-100)).level === "CRITICAL");
check("verify rejects a wrong level", !(await store.verify(-100, "NORMAL")));
const brokenStore = new ShieldStore({ filter: async () => { throw new Error("down"); }, create: async () => { throw new Error("down"); }, update: async () => { throw new Error("down"); } });
check("unreadable store returns null, not a guess", (await brokenStore.get(-100)) === null);
check("failed write reports failure", (await brokenStore.apply({ ...first, chatId: -100 })).ok === false);

console.log("studio");
check("status parses", parseStudioStatus("PUBLISHED") === "PUBLISHED");
check("unknown status is DRAFT", parseStudioStatus("WHATEVER") === "DRAFT");
const post = mapPost({ id: "p1", actor_id: 7, body: "hello", dest_chat_id: -100, status: "DRAFT", title: "t" });
check("post maps", post.id === "p1" && post.destChatId === -100 && post.status === "DRAFT");

const posts = [];
const studioClient = {
  filter: async (q) => ({ items: posts.filter((p) => (q.id ? p.id === q.id : p.actor_id === q.actor_id)) }),
  create: async (data) => { const row = { ...data, id: "p" + (posts.length + 1), created_date: "2026-12-05T00:00:00.000Z" }; posts.push(row); return row; },
  update: async (id, data) => { const row = posts.find((p) => p.id === id); Object.assign(row, data); return row; },
};
const repo = new StudioRepository(studioClient);
const draft = await repo.createDraft({ actorId: 7, body: "x".repeat(5000), destChatId: -100 });
check("draft created", draft?.status === "DRAFT");
check("body is bounded", draft.body.length === 4096);
check("status can advance", await repo.setStatus(draft.id, "PUBLISHED", { telegramMessageId: 99 }));
const stored = await repo.get(draft.id);
check("publish recorded with message id", stored.status === "PUBLISHED" && stored.telegramMessageId === 99);
check("published_at stamped", stored.publishedAt.length > 0);
check("recent lists by actor", (await repo.recent(7)).length === 1);
check("recent is empty for another actor", (await repo.recent(8)).length === 0);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
