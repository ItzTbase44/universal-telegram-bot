// NEXUS INSIGHT and NEXUS FLOW: pure decision logic plus repositories over fake clients.
import {
  parseRangeKey, rangeFor, withinRange, countRows, renderCount, groupByField, renderBreakdown, overview, digest, overviewCsv, LISTING_CAP,
} from "./.insight.mjs";
import { decodeDraft } from "./.flow-command.mjs";
import {
  decide, matchesConditions, parseConditions, parseActions, mapWorkflow, dedupeKey, parseFlowState, isFlowTrigger, isActionKind,
  FlowRepository, MAX_ACTION_CHAINS,
} from "./.flow.mjs";

let pass = 0, fail = 0;
function check(name, ok, extra) {
  if (ok) { pass += 1; console.log("  PASS " + name); }
  else { fail += 1; console.log("  FAIL " + name, extra ?? ""); }
}

const now = Date.parse("2026-12-05T12:00:00.000Z");

console.log("insight ranges");
check("range key parses", parseRangeKey("7d") === "7d");
check("unknown range is today", parseRangeKey("bogus") === "today");
check("today starts 24h back", rangeFor("today", now).since === "2026-12-04T12:00:00.000Z");
check("7d starts 7 days back", rangeFor("7d", now).since === "2026-11-28T12:00:00.000Z");
check("all has no since", rangeFor("all", now).since === null);
check("row inside range", withinRange({ at: "2026-12-05T10:00:00.000Z" }, rangeFor("today", now)));
check("row outside range", !withinRange({ at: "2026-12-01T10:00:00.000Z" }, rangeFor("today", now)));
check("row with no timestamp is excluded", !withinRange({ id: "x" }, rangeFor("7d", now)));

const rows = Array.from({ length: 120 }, (_, i) => ({ at: "2026-12-05T09:00:00.000Z", kind: i % 2 ? "a" : "b" }));
const exactClient = { filter: async () => ({ items: rows.slice(0, 5) }) };
const cappedClient = { filter: async () => ({ items: rows }) };
const deadClient = { filter: async () => { throw new Error("down"); } };

check("exact count", (await countRows(exactClient, rangeFor("today", now))).value === 5);
check("exact coverage", (await countRows(exactClient, rangeFor("today", now))).coverage === "exact");
check("capped coverage", (await countRows(cappedClient, rangeFor("today", now))).coverage === "capped");
check("unavailable source is not zero", (await countRows(deadClient, rangeFor("today", now))).coverage === "unavailable");
check("missing client is unavailable", (await countRows(null, rangeFor("today", now))).coverage === "unavailable");
check("cap constant is sane", LISTING_CAP === 100);

check("render exact", renderCount("Tickets", { value: 3, coverage: "exact" }) === "Tickets: 3");
check("render capped marks the plus", renderCount("Tickets", { value: 100, coverage: "capped" }).includes("100+"));
check("render unavailable", renderCount("Tickets", { value: 0, coverage: "unavailable" }).includes("unavailable"));
check("breakdown groups", groupByField([{ status: "ok" }, { status: "ok" }, { status: "bad" }], "status").ok === 2);
check("empty breakdown says zero observed", renderBreakdown("Outcomes", {}).includes("no observed events"));

const sources = {
  groups: exactClient, channels: exactClient, shield: cappedClient, spam: deadClient, moderation: exactClient,
  forward: exactClient, journal: exactClient, support: exactClient, vault: exactClient, studio: exactClient,
  joinRequests: exactClient, configHistory: exactClient, warnings: exactClient,
};
const report = await overview(sources, rangeFor("today", now));
check("overview has lines", report.lines.length > 10);
check("overview is not exact when a source is capped", report.exact === false);
check("overview shows unavailability", report.lines.some((line) => line.includes("unavailable")));
const allExact = await overview({ ...sources, shield: exactClient, spam: exactClient }, rangeFor("today", now));
check("overview exact when every source is exact", allExact.exact === true);
const line = await digest({ ...sources, support: deadClient }, -100, now);
check("digest is a single line", !line.includes("\n"));
check("digest marks unavailable", line.includes("n/a"));
const csv = overviewCsv(rangeFor("today", now), [{ label: "Groups", count: { value: 2, coverage: "exact" } }]);
check("csv header", csv.startsWith("metric,value,coverage,range"));
check("csv row", csv.includes("Groups,2,exact"));

console.log("flow logic");
check("state parses", parseFlowState("PAUSED") === "PAUSED");
check("unknown state is DISABLED", parseFlowState("LIVE") === "DISABLED");
check("trigger guard", isFlowTrigger("member_joined") && !isFlowTrigger("cron"));
check("action guard", isActionKind("notify_owners") && !isActionKind("ban_user"));
check("conditions parse keywords", parseConditions(JSON.stringify({ keywords: ["hi", "yo"] })).keywords.length === 2);
check("conditions survive bad json", Object.keys(parseConditions("{nope")).length === 0);
check("actions parse", parseActions(JSON.stringify([{ kind: "send_chat_message", text: "hi" }]))[0].kind === "send_chat_message");
check("unknown action kinds are dropped", parseActions(JSON.stringify([{ kind: "ban_user" }])).length === 0);

const base = mapWorkflow({
  id: "w1", chat_id: -100, name: "Greeter", trigger: "member_joined", state: "ACTIVE", enabled: true,
  actions: JSON.stringify([{ kind: "notify_owners", text: "" }]), conditions: "{}", run_count: 2,
});
check("workflow maps", base.trigger === "member_joined" && base.runCount === 2);
check("enabled false means no fire", decide({ ...base, enabled: false }, { id: "e", chatId: -100, trigger: "member_joined" }).fire === false);
check("disabled state does not fire", decide({ ...base, state: "PAUSED" }, { id: "e", chatId: -100, trigger: "member_joined" }).fire === false);
check("trigger mismatch does not fire", decide(base, { id: "e", chatId: -100, trigger: "message" }).fire === false);
check("other community does not fire", decide(base, { id: "e", chatId: -200, trigger: "member_joined" }).fire === false);
check("null chat does not fire", decide(base, { id: "e", chatId: null, trigger: "member_joined" }).fire === false);
check("matching event fires", decide(base, { id: "e", chatId: -100, trigger: "member_joined" }).fire === true);
check("depth budget stops loops", decide(base, { id: "e", chatId: -100, trigger: "member_joined", depth: MAX_ACTION_CHAINS + 1 }).fire === false);
check("no actions does not fire", decide({ ...base, actions: [] }, { id: "e", chatId: -100, trigger: "member_joined" }).fire === false);

const keyworded = { ...base, conditions: { keywords: ["help"] } };
check("keyword match", matchesConditions(keyworded, { id: "e", chatId: -100, trigger: "message", text: "I need HELP now" }));
check("keyword miss", !matchesConditions(keyworded, { id: "e", chatId: -100, trigger: "message", text: "hello" }));
check("keyword without text never matches", !matchesConditions(keyworded, { id: "e", chatId: -100, trigger: "message" }));
const exactFlow = { ...base, conditions: { exact: "NEXUS_FLOW_TEST" } };
check("exact match is whole-message", matchesConditions(exactFlow, { id: "e", chatId: -100, trigger: "message", text: "NEXUS_FLOW_TEST" }));
check("exact refuses a substring", !matchesConditions(exactFlow, { id: "e", chatId: -100, trigger: "message", text: "prefix NEXUS_FLOW_TEST" }));
const typed = { ...base, conditions: { messageType: "media" } };
check("type condition", matchesConditions(typed, { id: "e", chatId: -100, trigger: "message", messageType: "media" }));
check("type condition refuses text", !matchesConditions(typed, { id: "e", chatId: -100, trigger: "message", messageType: "text" }));
check("dedupe key is stable", dedupeKey("w1", "message:5") === "w1:message:5");

const workflows = [];
const runs = [];
const flowClient = {
  filter: async (q) => ({ items: workflows.filter((w) => (q.id ? w.id === q.id : w.chat_id === q.chat_id)) }),
  create: async (data) => { const row = { ...data, id: "w" + (workflows.length + 1), created_date: "2026-12-05T00:00:00.000Z" }; workflows.push(row); return row; },
  update: async (id, data) => { const row = workflows.find((w) => w.id === id); Object.assign(row, data); return row; },
};
const runClient = {
  filter: async (q) => ({ items: runs.filter((r) => (q.workflow_id ? r.workflow_id === q.workflow_id : r.dedupe_key === q.dedupe_key)) }),
  create: async (data) => { const row = { ...data, id: "r" + (runs.length + 1) }; runs.push(row); return row; },
  update: async (id, data) => ({ id, ...data }),
};
const repo = new FlowRepository(flowClient, runClient);
const created = await repo.create({ chatId: -100, name: "Watch", trigger: "message", conditions: { keywords: ["scam"] }, actions: [{ kind: "notify_owners", text: "" }], actorId: 8435391488 });
check("workflow is created disabled", created.state === "DISABLED" && created.enabled === false);
check("disabled workflow is not active", (await repo.active(-100)).length === 0);
check("enable writes", await repo.setState(created.id, "ACTIVE", 8435391488));
check("enable verified", await repo.verifyState(created.id, "ACTIVE"));
check("active list includes it", (await repo.active(-100)).length === 1);
check("other chat sees nothing", (await repo.list(-200)).length === 0);
check("run recorded", await repo.recordRun({ workflowId: created.id, chatId: -100, trigger: "message", eventId: "message:1", state: "COMPLETED", steps: ["notify_owners"] }));
check("dedupe detects the run", await repo.alreadyRan(created.id, "message:1"));
check("dedupe allows a new event", !(await repo.alreadyRan(created.id, "message:2")));
check("history reads back", (await repo.history(created.id)).length === 1);
check("markRun counts", await repo.markRun(created.id, 1));
check("run count stored", (await repo.get(created.id)).runCount === 1);
check("pause writes", await repo.setState(created.id, "PAUSED", 8435391488));
check("paused workflow is not active", (await repo.active(-100)).length === 0);
check("emergency stop disables", (await repo.emergencyStop(-100, 8435391488)) === 1);
check("emergency stop verified", (await repo.get(created.id)).state === "DISABLED");

const blindRuns = new FlowRepository(flowClient, { filter: async () => { throw new Error("down"); }, create: async () => { throw new Error("down"); }, update: async () => { throw new Error("down"); } });
check("unreadable dedupe store fails closed", await blindRuns.alreadyRan("w1", "message:1"));
check("unreadable history is empty, not invented", (await blindRuns.history("w1")).length === 0);
const brokenFlow = new FlowRepository({ filter: async () => { throw new Error("down"); }, create: async () => { throw new Error("down"); }, update: async () => { throw new Error("down"); } }, null);
check("unreadable workflow store lists nothing", (await brokenFlow.list(-100)).length === 0);
check("failed create returns null", (await brokenFlow.create({ chatId: -100, name: "x", trigger: "message", conditions: {}, actions: [], actorId: 1 })) === null);
check("failed state write returns false", (await brokenFlow.setState("x", "ACTIVE", 1)) === false);

console.log("flow draft state");
const decoded = decodeDraft({ id: "d1", step: "keyword", name: "Watch", trigger: "message", action: "insight_digest,studio_announce", keywords: "a,b" });
check("draft decodes", decoded && decoded.name === "Watch" && decoded.step === "keyword");
check("draft keeps the trigger", decoded.trigger === "message");
check("draft keeps the actions", decoded.actions.length === 2 && decoded.actions[0] === "insight_digest");
check("draft caps at three actions", decodeDraft({ id: "d3", step: "name", name: "x", action: "notify_owners,send_chat_message,insight_digest,studio_announce" }).actions.length === 3);
check("draft defaults to one action", decodeDraft({ id: "d4", step: "name", name: "x" }).actions.length === 1);
check("draft survives junk", decodeDraft({ id: "d2", step: "saved" }) === null);
check("missing draft is null", decodeDraft(null) === null);
check("keywords split", decoded.keywords.length === 2);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
