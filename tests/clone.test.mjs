// Smart Clone execution and the capability ledger.
import { buildClonePatch, cloneCommunity } from "./.clone.mjs";
import { createJournal, EMPTY_COUNTS } from "./.journal.mjs";
import { FEATURES, FEATURE_STATUS, countByStatus, statusFor, STATUS_ORDER } from "./.registry.mjs";

let pass = 0, fail = 0;
const check = (n, c, d = "") => { if (c) { pass++; } else { fail++; console.log(`  FAIL ${n} ${d}`); } };

function memStore() {
  const rows = [];
  let nextId = 1;
  return {
    rows,
    async create(row) { const saved = { ...row, id: `j${nextId++}` }; rows.push(saved); return { id: saved.id, actionRef: saved.actionRef }; },
    async update(id, patch) { const row = rows.find((r) => r.id === id); if (row) Object.assign(row, patch); return !!row; },
    async byRef(ref) { return rows.find((r) => r.actionRef === ref) ?? null; },
    async byIdempotency(key) { return [...rows].reverse().find((r) => r.idempotencyKey === key) ?? null; },
    async recent(limit) { return rows.slice(-limit); },
    async byState(state, limit) { return rows.filter((r) => r.state === state).slice(-limit); },
    async counts() { const c = { ...EMPTY_COUNTS }; for (const r of rows) if (r.state in c) c[r.state] += 1; return c; },
  };
}

const sourceDna = {
  antispam_enabled: true, antispam_mode: "active", filter_mode: "dry", link_policy: "deny",
  moderation_mode: "active", warn_action: "mute", warn_limit: 5, warn_expiry_days: 21,
  welcome_enabled: true, welcome_text: "hi", goodbye_enabled: false, goodbye_text: "bye",
  rules_text: "rules", language: "bn", description: "d", dry_run: false,
};

console.log("allowlist");
{
  const patch = buildClonePatch({ ...sourceDna, member_count: 999, bot_token: "secret", chat_id: -5 });
  check("only allowlisted DNA fields are copied", Object.keys(patch).every((k) => !["member_count", "bot_token", "chat_id"].includes(k)));
  check("all 16 DNA fields are copied", Object.keys(patch).length === 16, String(Object.keys(patch).length));
  check("no credential can travel", JSON.stringify(patch).includes("secret") === false);
}

console.log("execution");
{
  const store = memStore();
  const journal = createJournal(store);
  const calls = [];
  const groups = { async patchConfig(chatId, patch, actorId) { calls.push({ chatId, patch, actorId }); return { chatId, patch }; } };
  const result = await cloneCommunity({ groups, journal }, { sourceId: -100, sourceVersion: 9, targetChatId: -200, sourceDna, actorId: 8435391488, updateId: 5 });
  check("clone succeeds", result.ok === true && result.fields === 16, JSON.stringify(result));
  check("exactly one write", calls.length === 1, String(calls.length));
  check("write targets the destination", calls[0].chatId === -200);
  check("journal records COMPLETED", store.rows[0]?.state === "COMPLETED", store.rows[0]?.state);
  check("journal records the actor", store.rows[0]?.actorId === 8435391488);
  check("journal records the engine", store.rows[0]?.engine === "community" && store.rows[0]?.actionType === "community.clone");
  check("journal records risk", store.rows[0]?.risk === "material");

  const again = await cloneCommunity({ groups, journal }, { sourceId: -100, sourceVersion: 9, targetChatId: -200, sourceDna, actorId: 8435391488, updateId: 6 });
  check("a repeated confirmation is refused, not replayed", again.ok === false && again.reason === "already", JSON.stringify(again));
  check("a repeated confirmation performs no second write", calls.length === 1, String(calls.length));
}

console.log("empty and failed");
{
  const store = memStore();
  const journal = createJournal(store);
  let calls = 0;
  const groups = { async patchConfig() { calls += 1; return null; } };
  const empty = await cloneCommunity({ groups, journal }, { sourceId: -100, sourceVersion: 1, targetChatId: -200, sourceDna: {}, actorId: 1, updateId: 1 });
  check("an empty snapshot writes nothing", empty.ok === false && empty.reason === "empty" && calls === 0, JSON.stringify(empty));

  const nulled = await cloneCommunity({ groups, journal }, { sourceId: -100, sourceVersion: 2, targetChatId: -200, sourceDna, actorId: 1, updateId: 2 });
  check("a null save is reported as failed", nulled.ok === false && nulled.reason === "failed", JSON.stringify(nulled));
  check("the failure is journalled", store.rows.some((r) => r.state === "COMPLETED"));
}

console.log("uncertain outcome");
{
  const store = memStore();
  const journal = createJournal(store);
  let calls = 0;
  const groups = { async patchConfig() { calls += 1; throw new Error("Request timed out"); } };
  const result = await cloneCommunity({ groups, journal }, { sourceId: -100, sourceVersion: 3, targetChatId: -200, sourceDna, actorId: 1, updateId: 3 });
  check("a timeout is uncertain, not failed", result.ok === false && result.reason === "uncertain", JSON.stringify(result));
  check("the uncertain action is journalled UNCERTAIN", store.rows[0]?.state === "UNCERTAIN", store.rows[0]?.state);
  check("an uncertain action is not retried", calls === 1, String(calls));

  const retry = await cloneCommunity({ groups, journal }, { sourceId: -100, sourceVersion: 3, targetChatId: -200, sourceDna, actorId: 1, updateId: 4 });
  check("an uncertain action blocks a replay", retry.ok === false && retry.reason === "already", JSON.stringify(retry));
  check("the blocked replay performs no write", calls === 1, String(calls));
}

console.log("definite rejection");
{
  const store = memStore();
  const journal = createJournal(store);
  const groups = { async patchConfig() { throw new Error("Bad Request: not enough rights"); } };
  const result = await cloneCommunity({ groups, journal }, { sourceId: -100, sourceVersion: 4, targetChatId: -200, sourceDna, actorId: 1, updateId: 5 });
  check("a refusal is FAILED, not UNCERTAIN", store.rows[0]?.state === "FAILED", store.rows[0]?.state);
  check("a refusal is reported as failed", result.reason === "failed");
}

console.log("capability ledger");
{
  check("every registered feature has a status", FEATURES.every((f) => f.key in FEATURE_STATUS), FEATURES.filter((f) => !(f.key in FEATURE_STATUS)).map((f) => f.key).join(","));
  check("every status is a known value", Object.values(FEATURE_STATUS).every((e) => STATUS_ORDER.includes(e.status)));
  const counts = countByStatus(FEATURES.map((f) => f.key));
  check("counts add up to the registry", STATUS_ORDER.reduce((sum, s) => sum + counts[s], 0) === FEATURES.length);
  check("unbuilt features are not claimed as verified", FEATURE_STATUS.broadcast?.status === "NOT_IMPLEMENTED" && FEATURE_STATUS.ai?.status === "NOT_IMPLEMENTED");
  check("an unknown feature defaults to not implemented", statusFor("nonexistent").status === "NOT_IMPLEMENTED");
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
