// GUARD integration: evidence store, security mode, and the raid pipeline end to end.
// These are integration tests of the real modules against a fake store. They are not proof of
// behaviour against live Telegram, and are not labelled as such.
import { MembershipEvidence } from "./.evidence.mjs";
import { SecurityModeStore, parseSecurityMode, mayEnforce, DEFAULT_SECURITY_MODE } from "./.mode.mjs";
import { assessRaid } from "./.raid.mjs";
import { decideShield } from "./.shield.mjs";
import { classifyMembership } from "./.events.mjs";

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
const sink = () => {
  const written = [];
  const fn = async (entry) => { written.push(entry); };
  fn.written = written;
  return fn;
};

console.log("evidence store");
{
  const client = store();
  const events = sink();
  const evidence = new MembershipEvidence(client, events);
  const ok = await evidence.record({ chatId: CHAT, userId: 7, kind: "joined", at: NOW });
  check("a transition is written", ok === true);
  check("it is written as module evidence", events.written[0]?.kind === "module" && events.written[0]?.action === "membership.join", JSON.stringify(events.written[0]));
  check("no message content is stored", JSON.stringify(events.written[0]).includes("text") === false);

  const empty = await evidence.joinsSince(CHAT, NOW - 60000);
  check("an empty store reports empty, not safe", empty.status === "empty" && empty.joins.length === 0);

  const seeded = store([
    { chat_id: CHAT, action: "membership.join", at: new Date(NOW - 10000).toISOString() },
    { chat_id: CHAT, action: "membership.join", at: new Date(NOW - 30000).toISOString() },
    { chat_id: CHAT, action: "membership.join", at: new Date(NOW - 900000).toISOString() },
    { chat_id: -200, action: "membership.join", at: new Date(NOW - 5000).toISOString() },
  ]);
  const live = new MembershipEvidence(seeded, sink());
  const window = await live.joinsSince(CHAT, NOW - 120000);
  check("only this community is counted", window.joins.length === 2, String(window.joins.length));
  check("old joins fall outside the window", window.joins.every((at) => at >= NOW - 120000));
  check("a populated store reports ok", window.status === "ok");

  const broken = new MembershipEvidence({ async filter() { throw new Error("entity_list 429"); } }, sink());
  const down = await broken.joinsSince(CHAT, NOW - 120000);
  check("an unreachable store reports unavailable", down.status === "unavailable", down.status);
  check("an unreachable store yields no joins", down.joins.length === 0);
  check("the degraded reason is stated", down.detail.includes("unreachable"));
}

console.log("security mode");
{
  check("the default is detection", DEFAULT_SECURITY_MODE === "DETECTION");
  check("garbage parses to the default", parseSecurityMode("nonsense") === "DETECTION");
  check("a valid mode parses", parseSecurityMode("shadow") === "SHADOW");
  check("only enforcement may act", mayEnforce("ENFORCEMENT") === true && mayEnforce("SHADOW") === false && mayEnforce("DETECTION") === false);

  const client = store();
  const events = sink();
  const modes = new SecurityModeStore(client, events);
  check("a community with no record is detection", (await modes.get(CHAT)) === "DETECTION");
  check("setting a mode writes an event", (await modes.set(CHAT, "SHADOW", 8435391488)) === true);
  check("the event records the actor", events.written[0]?.actorId === 8435391488);
  check("the event stores the mode in its detail", events.written[0]?.detail === "SHADOW", String(events.written[0]?.detail));
  client.rows.push({ chat_id: CHAT, action: "guard.mode", detail: "SHADOW", at: new Date(NOW).toISOString() });
  check("the newest mode is read back", (await modes.get(CHAT)) === "SHADOW", await modes.get(CHAT));

  const broken = new SecurityModeStore({ async filter() { throw new Error("down"); } }, sink());
  check("an unreadable mode store falls back to detection", (await broken.get(CHAT)) === "DETECTION");
}

console.log("raid pipeline");
{
  const joins = Array.from({ length: 16 }, (_, i) => NOW - i * 1000);
  const raid = assessRaid(joins, NOW);
  check("a burst is assessed as critical", raid.level === "critical", raid.level);
  const shield = decideShield({ raid, spamHits: 0, floodHits: 0 });
  check("the shield follows the raid", shield.mode === "CRITICAL");
  check("the shield proposes bounded actions only", shield.actions.every((a) => ["notify_owners", "restrict_new_members", "slow_mode"].includes(a)));

  const quiet = assessRaid([NOW - 5000], NOW);
  check("a single join is not a raid", quiet.level === "none");

  const promotion = classifyMembership("member", "administrator", false);
  check("a promotion cannot feed a raid assessment", promotion.isJoin === false);
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
