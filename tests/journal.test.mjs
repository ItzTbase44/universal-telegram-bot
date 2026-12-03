import {
  classifyFailure, blocksReplay, sanitize, createJournal, newActionRef, EMPTY_COUNTS,
} from "./.journal.mjs";
import {
  COMMAND_REGISTRY, commandsFor, toTelegramCommands, syncTargets, planHash,
  scopeKindFor, staleCommands, languageFor,
} from "./.commands.mjs";
import { TEMPLATES, templateByKey, templatesFor, previewGroupTemplate, templatePatch, previewChannelTemplate } from "./.templates.mjs";
import { topicSupport, canManageTopics, topicRemediation } from "./.topics.mjs";
import { shouldSync } from "./.command-sync.mjs";

let pass = 0, fail = 0;
const check = (n, c, d = "") => { if (c) { pass++; } else { fail++; console.log(`  FAIL ${n} ${d}`); } };

console.log("failure classification");
check("a definitive refusal is FAILED", classifyFailure({ description: "Bad Request: not enough rights" }) === "FAILED");
check("a missing chat is FAILED", classifyFailure({ description: "Bad Request: chat not found" }) === "FAILED");
check("a timeout is UNCERTAIN", classifyFailure({ message: "request timed out" }) === "UNCERTAIN");
check("a 503 is UNCERTAIN", classifyFailure({ message: "503 Service Unavailable" }) === "UNCERTAIN");
check("a socket error is UNCERTAIN", classifyFailure({ message: "ECONNRESET" }) === "UNCERTAIN");
check("an unknown error is UNCERTAIN, never FAILED", classifyFailure({ message: "something odd" }) === "UNCERTAIN");
check("an empty error is UNCERTAIN", classifyFailure(null) === "UNCERTAIN");

console.log("replay blocking");
check("completed blocks replay", blocksReplay("COMPLETED"));
check("executing blocks replay", blocksReplay("EXECUTING"));
check("uncertain blocks replay", blocksReplay("UNCERTAIN"));
check("pending blocks replay", blocksReplay("PENDING"));
check("failed does not block", !blocksReplay("FAILED"));
check("cancelled does not block", !blocksReplay("CANCELLED"));

console.log("redaction");
check("a bot token is redacted", !sanitize("token 8844372626:AAHfoo_bar-baz1234567890").includes("AAHfoo"));
check("long opaque strings are redacted", !sanitize("a".repeat(40)).includes("a".repeat(40)));

function memoryStore() {
  const rows = [];
  let n = 0;
  return {
    rows,
    create: async (row) => { n += 1; const id = `id${n}`; rows.push({ ...row, id }); return { id, actionRef: row.actionRef }; },
    update: async (id, patch) => { const row = rows.find((r) => r.id === id); if (!row) return false; Object.assign(row, patch); return true; },
    byRef: async (ref) => rows.find((r) => r.actionRef === ref) ?? null,
    byIdempotency: async (key) => rows.filter((r) => r.idempotencyKey === key).sort((a, b) => a.createdAt.localeCompare(b.createdAt))[0] ?? null,
    recent: async (limit) => rows.slice(0, limit),
    byState: async (state, limit) => rows.filter((r) => r.state === state).slice(0, limit),
    counts: async () => { const c = { ...EMPTY_COUNTS }; for (const r of rows) c[r.state] += 1; return c; },
  };
}

const base = {
  actionRef: "a1", updateId: 1, actorId: 7, chatId: -100, engine: "community",
  actionType: "topic.create", args: { name: "x" }, risk: "material",
  authStatus: "telegram_administrator", idempotencyKey: "k1",
};

console.log("journal execution");
const store = memoryStore();
const journal = createJournal(store);
const okRun = await journal.run(base, async () => ({ thread: 5 }));
check("a successful action completes", okRun.ok && okRun.state === "COMPLETED");
check("intent is written before the side effect", store.rows.length === 1);
check("the row ends COMPLETED", store.rows[0].state === "COMPLETED");
check("the result is recorded", store.rows[0].resultJson.includes("thread"));

const replay = await journal.run(base, async () => ({ thread: 6 }));
check("a repeat of the same intent is refused", !replay.ok && replay.state === "REFUSED");
check("the repeat did not execute", store.rows.length === 1);

const failing = createJournal(memoryStore());
const failedRun = await failing.run({ ...base, idempotencyKey: "k2", actionRef: "a2" }, async () => { throw { description: "Bad Request: chat not found" }; });
check("a definitive refusal is FAILED", !failedRun.ok && failedRun.state === "FAILED");

const uncertainStore = memoryStore();
const uncertainJournal = createJournal(uncertainStore);
const uncertainRun = await uncertainJournal.run({ ...base, idempotencyKey: "k3", actionRef: "a3" }, async () => { throw new Error("request timed out"); });
check("a timeout is UNCERTAIN", !uncertainRun.ok && uncertainRun.state === "UNCERTAIN");
const uncertainReplay = await uncertainJournal.run({ ...base, idempotencyKey: "k3", actionRef: "a4" }, async () => ({ ok: true }));
check("an uncertain action is never retried automatically", uncertainReplay.state === "REFUSED");
check("the uncertain row is preserved", uncertainStore.rows.length === 1);

const brokenStore = memoryStore();
brokenStore.create = async () => null;
const refused = await createJournal(brokenStore).run({ ...base, idempotencyKey: "k4" }, async () => ({ ok: true }));
check("no journal write means no side effect", refused.state === "REFUSED");

console.log("journal recovery");
const recoveryStore = memoryStore();
const recoveryJournal = createJournal(recoveryStore);
await recoveryJournal.run({ ...base, idempotencyKey: "k5", actionRef: "a5" }, async () => { throw new Error("timed out"); });
const recovered = await recoveryJournal.recover("a5", "confirmed_completed", 7, "checked the channel");
check("an uncertain action can be marked completed", recovered.ok && recovered.state === "COMPLETED");
const badRecovery = await recoveryJournal.recover("a5", "confirmed_failed", 7, "again");
check("a completed action cannot be recovered again", !badRecovery.ok);
const missing = await recoveryJournal.recover("nope", "confirmed_failed", 7, "x");
check("an unknown reference is refused", !missing.ok);
check("action refs are short", newActionRef("d").length <= 16);

console.log("command registry");
check("every command name is lowercase and underscore only", COMMAND_REGISTRY.every((s) => /^[a-z_]+$/.test(s.name)));
check("no duplicate command names", new Set(COMMAND_REGISTRY.map((s) => s.name)).size === COMMAND_REGISTRY.length);
check("every command has three descriptions", COMMAND_REGISTRY.every((s) => s.description.en && s.description.bn && s.description.ar));
check("descriptions fit Telegram's limit", COMMAND_REGISTRY.every((s) => s.description.en.length <= 256));
check("private scope has start", commandsFor("private").some((s) => s.name === "start"));
check("owner scope has admin", commandsFor("owner").some((s) => s.name === "admin"));
check("owner commands are not in the private scope", !commandsFor("private").some((s) => s.name === "admin"));
check("group admin scope has dna", commandsFor("groupAdmin").some((s) => s.name === "dna"));
check("arabic descriptions exist", toTelegramCommands("private", "ar").every((x) => /[\u0600-\u06FF]/.test(x.description)));

console.log("command sync plan");
const targets = syncTargets([111, 222]);
check("four base scopes across four languages", targets.filter((t) => t.scopeKey !== "chat:111" && t.scopeKey !== "chat:222").length === 16);
check("each owner gets a private chat scope", targets.filter((t) => t.scopeKey.startsWith("chat:")).length === 8);
check("scope kinds resolve", scopeKindFor("all_group_chats") === "group" && scopeKindFor("chat:111") === "owner" && scopeKindFor("default") === "private");
check("language falls back to english", languageFor("zz") === "en" && languageFor("ar") === "ar");
check("the plan hash is stable", planHash([111]) === planHash([111]));
check("a different owner changes the hash", planHash([111]) !== planHash([222]));
check("stale commands are detected", staleCommands([{ command: "start", description: "x" }, { command: "ghost", description: "y" }], "private").join() === "ghost");
check("a known command is not stale", staleCommands([{ command: "start", description: "x" }], "private").length === 0);

console.log("sync staleness");
const stamp = { scope: "all", language: "all", commandCount: 40, hash: "abc", syncedAt: new Date().toISOString(), ok: true, detail: "" };
check("no stamp means sync", shouldSync(null, "abc"));
check("the same hash recently synced does not sync", !shouldSync(stamp, "abc"));
check("a changed hash syncs", shouldSync(stamp, "def"));
check("a failed stamp syncs", shouldSync({ ...stamp, ok: false }, "abc"));
check("an old stamp syncs", shouldSync({ ...stamp, syncedAt: new Date(Date.now() - 2 * 86400000).toISOString() }, "abc"));

console.log("templates");
check("eight templates ship", TEMPLATES.length === 8);
check("six group templates", templatesFor("group").length === 6);
check("two channel templates", templatesFor("channel").length === 2);
check("every template is named in three languages", TEMPLATES.every((t) => t.name.en && t.name.bn && t.name.ar));
check("group templates never enable enforcement", templatesFor("group").every((t) => t.dna.enforcement_enabled !== true));
check("group templates keep anti-spam in dry run", templatesFor("group").every((t) => t.dna.antispam_mode === undefined || t.dna.antispam_mode === "dry"));
const preview = previewGroupTemplate(templateByKey("public_chat"), { welcome_enabled: false, antispam_mode: "off" });
check("a preview shows real differences", preview.length > 0);
check("a matching template previews nothing", previewGroupTemplate(templateByKey("public_chat"), { ...templateByKey("public_chat").dna }).length === 0);
const patch = templatePatch(templateByKey("public_chat"), { welcome_enabled: "welcome_enabled", antispam_mode: "antispam_mode" });
check("only whitelisted columns reach the patch", Object.keys(patch).every((k) => k === "welcome_enabled" || k === "antispam_mode"));
const channelPreview = previewChannelTemplate(templateByKey("video_channel"), { post_monitoring: true, feature_enabled: true, notifications_enabled: true });
check("a matching channel template previews nothing", channelPreview.length === 0);
check("a changed channel column is reported", previewChannelTemplate(templateByKey("video_channel"), { post_monitoring: false, feature_enabled: true, notifications_enabled: true }).length === 1);

console.log("forum topics");
check("a non-supergroup is unsupported", !topicSupport("group", true).supported);
check("a supergroup without topics is unsupported", !topicSupport("supergroup", false).supported);
check("a forum supergroup is supported", topicSupport("supergroup", true).supported);
check("a creator can manage topics", canManageTopics({ status: "creator" }));
check("an admin with the right can", canManageTopics({ status: "administrator", can_manage_topics: true }));
check("an admin without the right cannot", !canManageTopics({ status: "administrator", can_manage_topics: false }));
check("a member cannot", !canManageTopics({ status: "member" }));
check("no member cannot", !canManageTopics(null));
check("a rights error names the fix", topicRemediation("Bad Request: not enough rights").includes("Manage topics"));
check("a closed topic error is explained", topicRemediation("TOPIC_CLOSED").includes("closed"));

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
