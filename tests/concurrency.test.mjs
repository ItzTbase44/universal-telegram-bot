import { Limiter } from "./.concurrency.mjs";

let pass = 0, fail = 0;
const check = (n, c, d = "") => { if (c) { pass++; console.log(`  PASS ${n}`); } else { fail++; console.log(`  FAIL ${n} ${d}`); } };
const tick = () => new Promise((r) => setTimeout(r, 0));

// --- the cap holds -----------------------------------------------------------
let clock = 0;
const limiter = new Limiter({ max: 2, queueMs: 100, timeoutMs: 50, now: () => clock, sleep: tick });
let running = 0, peak = 0;
const work = async () => { running++; peak = Math.max(peak, running); await tick(); running--; return "ok"; };
const results = await Promise.all([limiter.run(work), limiter.run(work), limiter.run(work)]);
check("all three complete", results.every((r) => r.ok === true));
check("never more than two at once", peak <= 2, `peak ${peak}`);
check("counter returns to zero", limiter.inFlight === 0);

// --- overload refuses instead of queueing forever ----------------------------
clock = 0;
const tight = new Limiter({ max: 1, queueMs: 30, timeoutMs: 500, now: () => clock, sleep: async (ms) => { clock += ms; } });
const hold = tight.run(async () => { await new Promise((r) => setTimeout(r, 20)); return 1; });
const second = await tight.run(async () => 2);
check("a full instance refuses", second.ok === false && second.reason === "overloaded");

// --- a deadline abandons the handler ----------------------------------------
const slow = new Limiter({ max: 1, queueMs: 10, timeoutMs: 20 });
const timed = await slow.run(() => new Promise((r) => setTimeout(() => r("late"), 200)));
check("a slow handler times out", timed.ok === false && timed.reason === "timeout");
check("a timed out slot is released", slow.inFlight === 0);
const after = await slow.run(async () => "fresh");
check("work still runs after a timeout", after.ok === true && after.value === "fresh");

// --- a thrown error is not disguised as a timeout ---------------------------
let threw = false;
try { await slow.run(async () => { throw new Error("boom"); }); } catch { threw = true; }
check("handler errors propagate", threw === true);
check("a thrown handler releases its slot", slow.inFlight === 0);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
