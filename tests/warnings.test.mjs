// Unit tests for the event-sourced warning repository.
// Run: npx esbuild src/lib/warnings.ts --bundle --format=esm --platform=node --outfile=tests/.warnings.mjs && node tests/warnings.test.mjs
import { WarningRepository } from "./.warnings.mjs";

let pass = 0;
let fail = 0;
const check = (name, cond, detail = "") => {
  if (cond) { pass += 1; console.log(`  PASS ${name}`); }
  else { fail += 1; console.log(`  FAIL ${name} ${detail}`); }
};

function makeClient(rows, opts = {}) {
  let calls = 0;
  return {
    async create() { if (opts.createFails) throw new Error("quota"); return { id: "new" }; },
    async update(id, data) {
      const row = rows.find((r) => r.id === id);
      if (!row) throw new Error("missing");
      Object.assign(row, data);
    },
    async filter(query, options = {}) {
      calls += 1;
      if (opts.failAt && calls >= opts.failAt) throw new Error("storage down");
      let out = rows.filter((r) => {
        if (query.chat_id !== undefined && r.chat_id !== query.chat_id) return false;
        if (query.user_id !== undefined && r.user_id !== query.user_id) return false;
        if (query.state !== undefined && r.state !== query.state) return false;
        const gt = query.expires_at?.$gt;
        if (gt && !(new Date(r.expires_at) > new Date(gt))) return false;
        const lte = query.created_date?.$lte;
        if (lte && !(new Date(r.created_date) <= new Date(lte))) return false;
        return true;
      });
      out.sort((a, b) => new Date(b.created_date) - new Date(a.created_date));
      const limit = options.limit ?? 50;
      return { items: out.slice(0, limit), has_more: out.length > limit };
    },
  };
}

const NOW = "2026-11-29T00:00:00.000Z";
const future = "2027-01-01T00:00:00.000Z";
const past = "2026-01-01T00:00:00.000Z";

const row = (id, updateId, createdAt, expiresAt = future) => ({
  id, chat_id: 1, user_id: 2, update_id: updateId, state: "active",
  reason: "r", source: "admin", created_date: createdAt, expires_at: expiresAt,
});

console.log("dedupe by update_id");
{
  const rows = [
    row("a", 100, "2026-11-28T10:00:03.000Z"),
    row("b", 100, "2026-11-28T10:00:02.000Z"),
    row("c", 101, "2026-11-28T10:00:01.000Z"),
  ];
  const repo = new WarningRepository(makeClient(rows));
  const c = await repo.count(1, 2, NOW);
  check("3 rows sharing 2 update_ids count as 2", c.distinct === 2, `got ${c.distinct}`);
  check("raw rows still reported", c.rows === 3, `got ${c.rows}`);
  check("reliable when fully paged", c.reliable === true);
}

console.log("expired and revoked excluded");
{
  const rows = [
    row("a", 100, "2026-11-28T10:00:01.000Z"),
    row("b", 101, "2026-11-28T10:00:02.000Z", past),
  ];
  const repo = new WarningRepository(makeClient(rows));
  const c = await repo.count(1, 2, NOW);
  check("expired row not counted", c.distinct === 1, `got ${c.distinct}`);
}

console.log("retry safety");
{
  const rows = [row("a", 100, "2026-11-28T10:00:01.000Z")];
  const repo = new WarningRepository(makeClient(rows));
  const before = (await repo.count(1, 2, NOW)).distinct;
  rows.push(row("b", 100, "2026-11-28T10:00:02.000Z")); // duplicate issuance
  const after = (await repo.count(1, 2, NOW)).distinct;
  check("re-issuing the same update does not raise the count", before === 1 && after === 1, `${before}->${after}`);
}

console.log("unreliable paths");
{
  const rows = Array.from({ length: 1001 }, (_, i) =>
    row(`r${i}`, i, new Date(Date.UTC(2026, 10, 28, 10, 0, 0, i)).toISOString()));
  const repo = new WarningRepository(makeClient(rows));
  const c = await repo.count(1, 2, NOW);
  check("page cap marks the count unreliable", c.reliable === false, c.reason);
  check("page cap reports why", c.reason === "page_cap_reached", c.reason);
}
{
  // More rows than one page, all sharing a timestamp: the cursor cannot advance.
  const rows = Array.from({ length: 250 }, (_, i) =>
    row(`r${i}`, i, "2026-11-28T10:00:00.000Z"));
  const repo = new WarningRepository(makeClient(rows));
  const c = await repo.count(1, 2, NOW);
  check("identical timestamps stall the cursor", c.reliable === false, c.reason);
  check("stall reported as cursor_stalled", c.reason === "cursor_stalled", c.reason);
}
{
  const repo = new WarningRepository(makeClient([], { failAt: 1 }));
  const c = await repo.count(1, 2, NOW);
  check("storage failure is not reported as zero", c.reliable === false, c.reason);
  check("storage failure reason", c.reason === "storage_unavailable", c.reason);
}

console.log("revoke and issue");
{
  const rows = [
    row("old", 100, "2026-11-28T10:00:01.000Z"),
    row("new", 101, "2026-11-28T10:00:09.000Z"),
  ];
  const repo = new WarningRepository(makeClient(rows));
  const revoked = await repo.revokeLatest(1, 2, 9, NOW);
  check("revokes the newest warning", revoked?.id === "new", revoked?.id);
  check("revocation persisted", rows.find((r) => r.id === "new").state === "revoked");
  const after = await repo.count(1, 2, NOW);
  check("count drops after revoke", after.distinct === 1, `got ${after.distinct}`);
}
{
  const repo = new WarningRepository(makeClient([], { createFails: true }));
  const res = await repo.issue({ chatId: 1, userId: 2, updateId: 5, messageId: null,
    reason: "x", source: "admin", actorId: 9, expiryDays: 30 });
  check("create failure is reported, not swallowed", res.ok === false && !!res.error);
}

console.log("duplicate copies of one warning");
{
  const rows = [
    row("a", 100, "2026-11-28T10:00:01.000Z"),
    row("b", 100, "2026-11-28T10:00:01.000Z"), // duplicate copy, same timestamp
    row("c", 101, "2026-11-28T10:00:05.000Z"),
  ];
  const repo = new WarningRepository(makeClient(rows));
  const before = (await repo.count(1, 2, NOW)).distinct;
  await repo.revokeLatest(1, 2, 9, NOW);
  const after = (await repo.count(1, 2, NOW)).distinct;
  check("revoking the newest warning drops the count by exactly one", before === 2 && after === 1, `${before}->${after}`);
  check("all copies of that update_id are revoked",
    rows.filter((r) => r.update_id === 101).every((r) => r.state === "revoked"));
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
