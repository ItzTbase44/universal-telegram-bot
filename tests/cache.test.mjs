// Cache behaviour: bounded entries, single-flight reads, and fail-closed refetch.
import { GroupRepository, DISPLAY_TTL_MS, DETECT_TTL_MS, ENFORCE_TTL_MS, clearGroupCache } from "./.groups.mjs";

let pass = 0, fail = 0;
const check = (n, c, d = "") => { if (c) { pass++; console.log(`  PASS ${n}`); } else { fail++; console.log(`  FAIL ${n} ${d}`); } };

function store(rows = []) {
  let reads = 0;
  let delayMs = 0;
  const client = {
    async filter(query) {
      reads += 1;
      if (delayMs) await new Promise((r) => setTimeout(r, delayMs));
      return { items: rows.filter((r) => r.chat_id === query.chat_id) };
    },
    async create(data) { return { ...data, id: "new" }; },
    async update() { return {}; },
  };
  return { client, reads: () => reads, setDelay: (ms) => { delayMs = ms; }, rows };
}

const row = {
  id: "g1", chat_id: -100, title: "Probe", chat_type: "supergroup", status: "active",
  antispam_mode: "dry", moderation_mode: "off", filter_mode: "off", link_policy: "allow",
  language: "en", member_count: 5,
};

// --- cache hit ---------------------------------------------------------------
clearGroupCache();
const s1 = store([row]);
const repo1 = new GroupRepository(s1.client);
const a = await repo1.getGroup(-100, "detect");
check("first read hits the entity", s1.reads() === 1 && a?.chatId === -100, String(s1.reads()));
const b = await repo1.getGroup(-100, "detect");
check("second read is served from cache", s1.reads() === 1 && b?.chatId === -100);

// --- absent chat is cached too ----------------------------------------------
const s2 = store([]);
const repo2 = new GroupRepository(s2.client);
check("an unregistered chat reads null", (await repo2.getGroup(-200, "detect")) === null);
await repo2.getGroup(-200, "detect");
check("the null result is cached", s2.reads() === 1, String(s2.reads()));

// --- single flight -----------------------------------------------------------
clearGroupCache();
const s3 = store([row]);
s3.setDelay(20);
const repo3 = new GroupRepository(s3.client);
const burst = await Promise.all(Array.from({ length: 25 }, () => repo3.getGroup(-100, "detect")));
check("25 concurrent misses collapse to one read", s3.reads() === 1, String(s3.reads()));
check("every concurrent caller gets the config", burst.every((g) => g?.chatId === -100));

// --- enforcement tier is stricter than detection -----------------------------
check("enforce ttl is the shortest", ENFORCE_TTL_MS < DISPLAY_TTL_MS && DISPLAY_TTL_MS < DETECT_TTL_MS);

// --- fail closed -------------------------------------------------------------
clearGroupCache();
const failing = {
  async filter() { throw new Error("entity_list failed"); },
  async create() { return {}; },
  async update() { return {}; },
};
const repo4 = new GroupRepository(failing);
check("a failed read denies instead of allowing", (await repo4.getGroup(-300, "detect")) === null);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
