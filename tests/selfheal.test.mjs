// T-001 / T-002 regressions: failure classification and entitlement idempotency.
import { classifyFailure, createJournal } from "./.journal.mjs";

let pass = 0, fail = 0;
const check = (name, cond, extra = "") => {
  if (cond) { pass += 1; console.log(`  PASS ${name}`); }
  else { fail += 1; console.log(`  FAIL ${name} ${extra}`); }
};

const definite = new Error("that user has never started the bot");
definite.definite = true;

check("a marked refusal is FAILED", classifyFailure(definite) === "FAILED");
check("a known refusal phrase is FAILED", classifyFailure(new Error("that user has never started the bot")) === "FAILED");
check("a timeout stays UNCERTAIN", classifyFailure(new Error("Request timed out")) === "UNCERTAIN");
check("an unknown error stays UNCERTAIN", classifyFailure(new Error("weird")) === "UNCERTAIN");
check("an empty error stays UNCERTAIN", classifyFailure(undefined) === "UNCERTAIN");

function store() {
  const rows = new Map(); let n = 0;
  return {
    rows,
    async create(row) { n += 1; const id = String(n); rows.set(id, { ...row, id }); return { id, actionRef: row.actionRef }; },
    async update(id, patch) { const r = rows.get(id); if (!r) return false; rows.set(id, { ...r, ...patch }); return true; },
    async byRef(ref) { return [...rows.values()].find((r) => r.actionRef === ref) ?? null; },
    async byIdempotency(key) { return [...rows.values()].find((r) => r.idempotencyKey === key) ?? null; },
    async recent() { return [...rows.values()]; },
    async byState(state) { return [...rows.values()].filter((r) => r.state === state); },
    async counts() { return { PENDING: 0, AUTHORIZED: 0, EXECUTING: 0, COMPLETED: 0, FAILED: 0, UNCERTAIN: 0, CANCELLED: 0 }; },
  };
}

const s = store();
const journal = createJournal(s);
const spec = {
  actionRef: "p1", updateId: 1, actorId: 1, chatId: null, engine: "command",
  actionType: "entitlement.grant", args: { target: 42 }, risk: "material",
  authStatus: "super_owner", idempotencyKey: "entitlement:grant:42:LIFETIME_PREMIUM",
};
let writes = 0;
const first = await journal.run(spec, async () => { writes += 1; return true; });
check("first grant completes", first.ok === true && writes === 1);
const second = await journal.run({ ...spec, actionRef: "p2" }, async () => { writes += 1; return true; });
check("repeat grant is refused", second.ok === false && second.state === "REFUSED");
check("repeat grant wrote nothing", writes === 1);

console.log(`\n${pass} passed, ${fail} failed`);
if (fail > 0) process.exit(1);
