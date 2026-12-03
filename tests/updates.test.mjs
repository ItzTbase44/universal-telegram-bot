// Claim store: at-most-once update claiming under the create-first design.
import { UpdateClaimStore, canonicalOf, isLive, isTerminal, LEASE_MS } from "./.updates.mjs";

let pass = 0, fail = 0;
const check = (n, c, d = "") => { if (c) { pass++; console.log(`  PASS ${n}`); } else { fail++; console.log(`  FAIL ${n} ${d}`); } };

/** Shared in-memory table, so two stores can race against the same rows. */
function table(options = {}) {
  const rows = [];
  let seq = 0;
  let creates = 0;
  let lists = 0;
  let bulks = 0;
  const client = {
    async create(data) {
      creates += 1;
      if (options.failCreate) throw new Error("entity_create failed");
      const record = {
        ...data,
        id: options.hideCreateId ? undefined : `r${++seq}`,
        created_date: new Date(Date.UTC(2026, 11, 3, 0, 0, 0, seq)).toISOString(),
      };
      rows.push(record);
      return { ...record };
    },
    async filter(query, opts) {
      lists += 1;
      if (options.failList) throw new Error("entity_list failed");
      const items = rows
        .filter((r) => r.update_id === query.update_id)
        .slice(0, opts?.limit ?? 20)
        .map((r) => ({ ...r }));
      return { items };
    },
    async update(id, data) {
      const row = rows.find((r) => r.id === id);
      if (row) Object.assign(row, data);
      return row;
    },
    async updateMany() {
      bulks += 1;
      throw new Error("bulk compare-and-set must not be used by the claim path");
    },
  };
  return { rows, client, stats: () => ({ creates, lists, bulks }) };
}

const req = (updateId, token) => ({
  updateId,
  claimToken: token,
  chatId: -100123,
  chatType: "supergroup",
  updateKind: "message",
  command: null,
  actorId: 42,
});

// --- single claim -------------------------------------------------------------
const a = table();
const storeA = new UpdateClaimStore(a.client);
const first = await storeA.claim(req(500, "tok-a"));
check("first claim is claimed", first.outcome === "claimed", first.outcome);
check("claim reports its record id", first.recordId === "r1", first.recordId);
check("claim path spends one create and one list", a.stats().creates === 1 && a.stats().lists === 1, JSON.stringify(a.stats()));
check("claim path never spends a bulk call", a.stats().bulks === 0);

// --- live duplicate -----------------------------------------------------------
const live = await storeA.claim(req(500, "tok-b"));
check("a live claim blocks a second claim", live.outcome === "duplicate", live.outcome);
check("duplicate reason is live_claim_held", live.reason === "live_claim_held", live.reason);
check("duplicate points at the original record", live.recordId === "r1", live.recordId);

// --- finished update ----------------------------------------------------------
await storeA.finish("r1", "done");
const afterDone = await storeA.claim(req(500, "tok-c"));
check("a finished update is a duplicate", afterDone.outcome === "duplicate", afterDone.outcome);
check("finished duplicate is already_terminal", afterDone.reason === "already_terminal", afterDone.reason);

// --- concurrent claims on a fresh update --------------------------------------
const b = table();
const s1 = new UpdateClaimStore(b.client);
const s2 = new UpdateClaimStore(b.client);
const [one, two] = await Promise.all([s1.claim(req(600, "tok-1")), s2.claim(req(600, "tok-2"))]);
const outcomes = [one.outcome, two.outcome].sort();
check("exactly one of two simultaneous claims wins", outcomes[0] === "claimed" && outcomes[1] === "duplicate", JSON.stringify(outcomes));
check("the winner and the loser agree on the record", one.recordId === two.recordId, `${one.recordId} vs ${two.recordId}`);

// --- create without an id -----------------------------------------------------
const c = table({ hideCreateId: true });
const storeC = new UpdateClaimStore(c.client);
const noId = await storeC.claim(req(700, "tok-x"));
check("a create without an id still claims by token", noId.outcome === "claimed", noId.outcome);

// --- fail closed --------------------------------------------------------------
const d = table({ failCreate: true });
const broken = await new UpdateClaimStore(d.client).claim(req(800, "tok-y"));
check("a failed create is unavailable, not claimed", broken.outcome === "unavailable", broken.outcome);
check("unavailable carries a reason", String(broken.reason).includes("entity_create"), String(broken.reason));

const e = table({ failList: true });
const brokenList = await new UpdateClaimStore(e.client).claim(req(900, "tok-z"));
check("a failed list is unavailable, not claimed", brokenList.outcome === "unavailable", brokenList.outcome);

// --- helpers ------------------------------------------------------------------
const now = Date.now();
check("terminal states are recognised", isTerminal({ state: "done" }) && isTerminal({ state: "failed" }));
check("processing is not terminal", isTerminal({ state: "processing" }) === false);
check("a fresh claim is live", isLive({ state: "processing", claimed_at: new Date(now).toISOString() }, now));
check("an expired claim is not live", isLive({ state: "processing", claimed_at: new Date(now - LEASE_MS - 1).toISOString() }, now) === false);
check("a released claim is not live", isLive({ state: "released", claimed_at: new Date(now).toISOString() }, now) === false);
check("canonical prefers the earliest record", String(canonicalOf([{ id: "b", created_date: "2026-12-03T00:00:02" }, { id: "a", created_date: "2026-12-03T00:00:01" }]).id) === "a");
check("canonical of nothing is null", canonicalOf([]) === null);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
