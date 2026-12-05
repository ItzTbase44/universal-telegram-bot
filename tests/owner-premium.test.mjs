// Local reproduction of the premium command path, with no deployment.
import { registerOwnerManagement } from "./.owners.mjs";

let pass = 0, fail = 0;
function check(name, cond, extra) {
  if (cond) { pass++; console.log("  PASS", name); }
  else { fail++; console.log("  FAIL", name, extra === undefined ? "" : JSON.stringify(extra)); }
}

const ROOT_A = 8435391488;
const ROOT_B = 9052925280;

function harness() {
  const replies = [];
  const events = [];
  const runs = [];
  const store = new Map([[777000555, { id: "u1", userId: 777000555, plan: "FREE", role: "REGISTERED_USER" }]]);
  const handlers = {};
  const deps = {
    config: { ownerIds: [ROOT_A, ROOT_B], botToken: "t", webhookSecret: "s" },
    log: { info() {}, warn() {}, error() {} },
    build: { version: "test", sourceHash: "x", phase: 1 },
    users: {
      store,
      async get(id) { return store.get(Number(id)) ?? null; },
      async setPlan(id, plan) {
        const row = store.get(Number(id));
        if (!row) return false;
        row.plan = plan;
        return true;
      },
      async setRole() { return true; },
    },
    journal: {
      runs,
      async run(spec, fn) {
        runs.push(spec);
        try {
          const value = await fn();
          return { ok: true, state: "COMPLETED", value, actionRef: spec.actionRef };
        } catch (error) {
          return { ok: false, state: "FAILED", error: String(error), actionRef: spec.actionRef };
        }
      },
    },
    systemEvents: async (entry) => { events.push(entry); },
    moderationAudit: async () => {},
  };
  const bot = { handlers, command(name, fn) { handlers[name] = fn; }, callbackQuery() {}, on() {}, use() {} };
  registerOwnerManagement(bot, deps);
  const ctx = (text, from = ROOT_A) => ({
    update: { update_id: 1 }, from: { id: from }, chat: { id: from, type: "private" }, match: text,
    reply: async (body) => { replies.push(String(body)); },
    answerCallbackQuery: async () => {},
  });
  return { bot, deps, replies, events, runs, store, ctx };
}

console.log("owner premium");

{
  const h = harness();
  await h.bot.handlers.grantpremium(h.ctx(" 777000555"));
  check("known user gets a journal intent", h.runs.length === 1, h.runs.length);
  check("known user plan is stored", h.store.get(777000555).plan === "LIFETIME_PREMIUM", h.store.get(777000555));
  check("reply claims success", /granted/i.test(h.replies.join(" ")), h.replies);
  check("no degraded path taken", h.events.length === 0, h.events);
}

{
  const h = harness();
  await h.bot.handlers.grantpremium(h.ctx(" 123456789"));
  check("unknown user writes nothing", h.store.has(123456789) === false);
  check("unknown user is not claimed as granted", !/✅/u.test(h.replies.join(" ")), h.replies);
}

{
  const h = harness();
  await h.bot.handlers.revokepremium(h.ctx(" 777000555"));
  check("revoke writes FREE", h.store.get(777000555).plan === "FREE", h.store.get(777000555));
}

{
  const h = harness();
  await h.bot.handlers.revokepremium(h.ctx(` ${ROOT_A}`));
  check("root revocation refused", !/✅/u.test(h.replies.join(" ")), h.replies);
  check("root revocation wrote no journal", h.runs.length === 0, h.runs.length);
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
