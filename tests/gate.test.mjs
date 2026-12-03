// GATE: join request evidence, approval policy, invite link validation, execution contexts.
import {
  JoinRequestStore, parsePolicy, isStale, canAutoApprove, validateInviteOptions,
  requestKey, DEFAULT_APPROVAL_POLICY, REQUEST_TTL_MS,
} from "./.gate.mjs";
import { isTestChat, executionContext, countsInProduction, shouldNotifyOwners, contextLabel } from "./.isolation.mjs";

let pass = 0, fail = 0;
const check = (n, c, d = "") => { if (c) { pass++; } else { fail++; console.log(`  FAIL ${n} ${d}`); } };
const CHAT = -1005771704485;
const NOW = Date.UTC(2026, 11, 3, 12, 0, 0);

function store(seed = []) {
  const rows = [...seed];
  return {
    rows,
    async filter(query, options = {}) {
      const matched = rows.filter((row) => Object.entries(query).every(([k, v]) => row[k] === v));
      const sorted = options.sort === "-at" ? [...matched].sort((a, b) => String(b.at).localeCompare(String(a.at))) : matched;
      return { items: sorted.slice(0, options.limit ?? 50) };
    },
  };
}
const sink = () => { const w = []; const f = async (e) => { w.push(e); }; f.written = w; return f; };

console.log("policy");
{
  check("the default policy is manual review", DEFAULT_APPROVAL_POLICY === "manual");
  check("garbage parses to manual", parsePolicy("whatever") === "manual");
  check("auto parses", parsePolicy("AUTO") === "auto");
  check("manual policy never auto-approves", canAutoApprove("manual", { requireVerification: false, verified: true, stale: false }).approved === false);
  check("auto policy approves a fresh request", canAutoApprove("auto", { requireVerification: false, verified: false, stale: false }).approved === true);
  check("auto policy refuses a stale request", canAutoApprove("auto", { requireVerification: false, verified: false, stale: true }).approved === false);
  check("verification still blocks auto approval", canAutoApprove("auto", { requireVerification: true, verified: false, stale: false }).approved === false);
  check("a verified member passes the requirement", canAutoApprove("auto", { requireVerification: true, verified: true, stale: false }).approved === true);
}

console.log("staleness");
{
  const fresh = new Date(NOW - 60000).toISOString();
  const old = new Date(NOW - REQUEST_TTL_MS - 1000).toISOString();
  check("a fresh request is not stale", isStale(fresh, NOW) === false);
  check("an old request is stale", isStale(old, NOW) === true);
  check("an unparseable timestamp is treated as stale", isStale("not-a-date", NOW) === true);
}

console.log("invite validation");
{
  check("a plain link is valid", validateInviteOptions({}).ok === true);
  check("a named link is valid", validateInviteOptions({ name: "vip" }).ok === true);
  check("a blank name is refused", validateInviteOptions({ name: "   " }).ok === false);
  check("a 33 character name is refused", validateInviteOptions({ name: "x".repeat(33) }).ok === false);
  check("a 32 character name is accepted", validateInviteOptions({ name: "x".repeat(32) }).ok === true);
  check("a negative expiry is refused", validateInviteOptions({ expireSeconds: -5 }).ok === false);
  check("a positive expiry is accepted", validateInviteOptions({ expireSeconds: 3600 }).ok === true);
  check("a zero member limit is refused", validateInviteOptions({ memberLimit: 0 }).ok === false);
  check("a member limit on a join-request link is refused", validateInviteOptions({ createsJoinRequest: true, memberLimit: 10 }).ok === false);
  check("a join-request link without a limit is accepted", validateInviteOptions({ createsJoinRequest: true }).ok === true);
  const refusal = validateInviteOptions({ createsJoinRequest: true, memberLimit: 10 });
  check("the refusal explains itself", refusal.ok === false && refusal.reason.includes("member limit"));
}

console.log("request store");
{
  const client = store();
  const events = sink();
  const gate = new JoinRequestStore(client, events);
  check("a request is recorded", (await gate.record({ chatId: CHAT, userId: 555, at: new Date(NOW).toISOString(), linkName: "vip" })) === true);
  check("it is stored as module evidence", events.written[0]?.action === "gate.join_request" && events.written[0]?.kind === "module");
  check("no message content is stored", JSON.stringify(events.written[0]).includes("text") === false);

  const empty = await gate.snapshot(CHAT, NOW);
  check("an empty store reports empty, not clear", empty.empty === true && empty.requests.length === 0);
  check("an empty store defaults to manual policy", empty.policy === "manual");

  const seeded = store([
    { chat_id: CHAT, action: "gate.join_request", actor_id: 555, detail: `${new Date(NOW - 60000).toISOString()}|vip`, at: new Date(NOW - 60000).toISOString() },
    { chat_id: CHAT, action: "gate.join_request", actor_id: 556, detail: `${new Date(NOW - 120000).toISOString()}|`, at: new Date(NOW - 120000).toISOString() },
    { chat_id: CHAT, action: "gate.join_request", actor_id: 556, detail: `${new Date(NOW - 130000).toISOString()}|`, at: new Date(NOW - 130000).toISOString() },
    { chat_id: CHAT, action: "gate.join_request", actor_id: 557, detail: `${new Date(NOW - REQUEST_TTL_MS - 5000).toISOString()}|`, at: new Date(NOW - REQUEST_TTL_MS - 5000).toISOString() },
    { chat_id: CHAT, action: "gate.decision", actor_id: 1, detail: `approved|558|${new Date(NOW).toISOString()}`, at: new Date(NOW).toISOString() },
    { chat_id: CHAT, action: "gate.policy", actor_id: 1, detail: "auto", at: new Date(NOW).toISOString() },
    { chat_id: -200, action: "gate.join_request", actor_id: 559, detail: `${new Date(NOW).toISOString()}|`, at: new Date(NOW).toISOString() },
  ]);
  const snap = await new JoinRequestStore(seeded, sink()).snapshot(CHAT, NOW);
  check("duplicate requests for one person collapse", snap.requests.filter((r) => r.userId === 556).length === 1);
  check("other communities are not mixed in", snap.requests.every((r) => r.userId !== 559));
  check("an old request is marked stale", snap.requests.find((r) => r.userId === 557)?.stale === true);
  check("stale requests are counted", snap.stale === 1, String(snap.stale));
  check("decisions are counted", snap.approved === 1 && snap.rejected === 0);
  check("the stored policy is read back", snap.policy === "auto");
  check("the link name is preserved", snap.requests.find((r) => r.userId === 555)?.linkName === "vip");

  const decided = await gate.decide({ chatId: CHAT, userId: 555, decision: "rejected", actorId: 8435391488, at: new Date(NOW).toISOString() });
  check("a decision is recorded", decided === true);
  check("the decision records its actor", events.written[1]?.actorId === 8435391488);
  check("the decision records its outcome", events.written[1]?.outcome === "denied");
  check("the policy change is stored", (await gate.setPolicy(CHAT, "auto", 8435391488)) === true);

  const broken = new JoinRequestStore({ async filter() { throw new Error("entity_list 429"); } }, sink());
  const down = await broken.snapshot(CHAT, NOW);
  check("an unreachable store is reported, not hidden", down.unavailable === true);
  check("an unreachable store claims no requests", down.requests.length === 0);
}

console.log("request dedupe key");
{
  check("the same request maps to one key", requestKey(CHAT, 555, new Date(NOW).toISOString()) === requestKey(CHAT, 555, new Date(NOW + 300).toISOString()));
  check("a different person is a different key", requestKey(CHAT, 555, new Date(NOW).toISOString()) !== requestKey(CHAT, 556, new Date(NOW).toISOString()));
}

console.log("execution contexts");
{
  check("the probe range is TEST", isTestChat(-1009999999001) === true);
  check("a real community is not TEST", isTestChat(-1005771704485) === false);
  check("null is not TEST", isTestChat(null) === false);
  check("the context is labelled", executionContext(-1009999999001) === "TEST" && executionContext(-1005771704485) === "PRODUCTION");
  check("test chats stay out of production statistics", countsInProduction(-1009999999001) === false && countsInProduction(-1005771704485) === true);
  check("test incidents do not notify owners", shouldNotifyOwners(-1009999999001) === false);
  check("production incidents may notify owners", shouldNotifyOwners(-1005771704485) === true);
  check("an authorized test may notify", shouldNotifyOwners(-1009999999001, true) === true);
  check("records carry a context label", contextLabel(-1009999999001) === "context=TEST");
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
