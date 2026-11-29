// Phase 8 tests: route filtering, delivery bookkeeping, route and event stores.
import { mediaTypeOf, parseList, evaluate, bodyOf } from "./.ffilters.mjs";
import { dedupeKey, classifyFailure, shouldRetry, MAX_ATTEMPTS } from "./.fplan.mjs";
import { ForwardRouteRepository, makeRouteId } from "./.forward-routes.mjs";
import { ForwardEventRepository } from "./.forward-events.mjs";

let pass = 0, fail = 0;
const check = (n, c, d = "") => { if (c) { pass++; console.log(`  PASS ${n}`); } else { fail++; console.log(`  FAIL ${n} ${d}`); } };

const route = (over = {}) => ({
  routeId: "r1", enabled: true, keywordsInclude: [], keywordsExclude: [],
  mediaTypes: [], captionMode: "keep", captionTemplate: "", ...over,
});

console.log("media typing");
check("text", mediaTypeOf({ text: "hi" }) === "text");
check("photo", mediaTypeOf({ photo: [{}] }) === "photo");
check("video", mediaTypeOf({ video: {} }) === "video");
check("animation", mediaTypeOf({ animation: {} }) === "animation");
check("document", mediaTypeOf({ document: {} }) === "document");
check("audio", mediaTypeOf({ audio: {} }) === "audio");
check("voice", mediaTypeOf({ voice: {} }) === "voice");
check("unknown", mediaTypeOf({}) === "other");
check("caption body used when no text", bodyOf({ caption: "cap" }) === "cap");
check("list parsing trims and lowercases", parseList(" Photo , Video ,,").join("|") === "photo|video");

console.log("route evaluation");
check("disabled route forwards nothing", evaluate(route({ enabled: false }), { text: "x" }).forward === false);
check("allowed media passes", evaluate(route({ mediaTypes: ["text"] }), { text: "x" }).forward === true);
check("disallowed media blocked", evaluate(route({ mediaTypes: ["photo"] }), { text: "x" }).forward === false);
check("excluded keyword blocked", evaluate(route({ keywordsExclude: ["spam"] }), { text: "buy spam now" }).forward === false);
check("exclude is case insensitive", evaluate(route({ keywordsExclude: ["SPAM"] }), { text: "spam" }).forward === false);
check("include keyword present passes", evaluate(route({ keywordsInclude: ["sale"] }), { text: "big sale" }).forward === true);
check("include keyword missing blocks", evaluate(route({ keywordsInclude: ["sale"] }), { text: "quiet" }).forward === false);
check("any of several includes passes", evaluate(route({ keywordsInclude: ["a", "sale"] }), { text: "sale" }).forward === true);
check("caption kept", evaluate(route(), { photo: [{}], caption: "orig" }).caption === "orig");
check("caption stripped", evaluate(route({ captionMode: "strip" }), { photo: [{}], caption: "orig" }).caption === null);
check("custom caption applied", evaluate(route({ captionMode: "custom", captionTemplate: "via bot" }), { photo: [{}] }).caption === "via bot");
check("empty custom template means no caption", evaluate(route({ captionMode: "custom", captionTemplate: "" }), { photo: [{}] }).caption === null);
check("text with no caption yields null", evaluate(route(), { text: "hi" }).caption === null);

console.log("delivery bookkeeping");
check("dedupe key is stable", dedupeKey("r1", -100, 5) === dedupeKey("r1", -100, 5));
check("different routes differ", dedupeKey("r1", -100, 5) !== dedupeKey("r2", -100, 5));
check("different messages differ", dedupeKey("r1", -100, 5) !== dedupeKey("r1", -100, 6));
check("429 is retryable", classifyFailure("Error: 429: Too Many Requests") === "retryable");
check("timeout is uncertain", classifyFailure("Error: request timed out") === "uncertain");
check("network is uncertain", classifyFailure("TypeError: fetch failed") === "uncertain");
check("403 is permanent", classifyFailure("Error: 403 Forbidden") === "permanent");
check("chat not found is permanent", classifyFailure("Bad Request: chat not found") === "permanent");
check("unknown is treated as uncertain", classifyFailure("something odd") === "uncertain");
check("retryable retries", shouldRetry("retryable", 1).retry === true);
check("uncertain never retries", shouldRetry("uncertain", 1).retry === false);
check("permanent never retries", shouldRetry("permanent", 1).retry === false);
check("attempt limit stops retries", shouldRetry("retryable", MAX_ATTEMPTS).retry === false);

function store() {
  const rows = [];
  return {
    rows,
    filter: async (q) => ({
      items: rows.filter((r) =>
        (q.source_chat_id === undefined || r.source_chat_id === q.source_chat_id) &&
        (q.enabled === undefined || r.enabled === q.enabled) &&
        (q.route_id === undefined || r.route_id === q.route_id) &&
        (q.dedupe_key === undefined || r.dedupe_key === q.dedupe_key) &&
        (q.chat_id === undefined || r.chat_id === q.chat_id)),
    }),
    create: async (d) => { const row = { id: `x${rows.length + 1}`, ...d }; rows.push(row); return row; },
    update: async (id, d) => { const row = rows.find((r) => r.id === id); if (row) Object.assign(row, d); return row; },
  };
}

console.log("route store");
{
  const client = store();
  const repo = new ForwardRouteRepository(client);
  const a = await repo.create({ sourceChatId: -100, sourceChatType: "supergroup", destChatId: -200, destChatType: "supergroup", name: "A", by: 999 });
  check("route created", a?.routeId === "r1" && client.rows.length === 1);
  check("route starts enabled", a?.enabled === true);
  check("route defaults to keeping the caption", a?.captionMode === "keep");

  const dup = await repo.create({ sourceChatId: -100, sourceChatType: "supergroup", destChatId: -200, destChatType: "supergroup", name: "again", by: 999 });
  check("duplicate source-destination does not create a row", client.rows.length === 1);
  check("duplicate returns the existing route", dup?.routeId === "r1");

  const b = await repo.create({ sourceChatId: -100, sourceChatType: "supergroup", destChatId: -300, destChatType: "supergroup", name: "B", by: 999 });
  check("one source to many destinations works", b?.routeId === "r2" && client.rows.length === 2);
  const c = await repo.create({ sourceChatId: -400, sourceChatType: "supergroup", destChatId: -300, destChatType: "supergroup", name: "C", by: 999 });
  check("many sources to one destination works", c?.routeId === "r3" && client.rows.length === 3);

  check("forSource returns only that source", (await repo.forSource(-100)).length === 2);
  check("forSource on an unused chat is empty", (await repo.forSource(-999)).length === 0);

  await repo.patch("r2", { media_types: "photo,video" }, 999);
  check("patch applies to one route only", (await repo.byRouteId("r2"))?.mediaTypes.join(",") === "photo,video");
  check("the other route is untouched", (await repo.byRouteId("r1"))?.mediaTypes.length === 0);
  check("patch bumps the config version", (await repo.byRouteId("r2"))?.configVersion === 2);

  check("remove succeeds", await repo.remove("r1") === true);
  check("removed route is disabled", (await repo.byRouteId("r1"))?.enabled === false);
  check("forSource hides disabled routes", (await repo.forSource(-100)).length === 1);
  check("removing an unknown route is false", await repo.remove("nope") === false);
  check("route ids are distinct", new Set((await repo.all()).map((r) => r.routeId)).size === 3);
  check("id generator increments", makeRouteId(0) === "r1" && makeRouteId(35) === "r10");
}
{
  const broken = { filter: async () => { throw new Error("down"); }, create: async () => { throw new Error("down"); }, update: async () => { throw new Error("down"); } };
  const repo = new ForwardRouteRepository(broken);
  check("failed read yields no routes", (await repo.forSource(-100)).length === 0);
  check("failed create returns null", await repo.create({ sourceChatId: -1, sourceChatType: "g", destChatId: -2, destChatType: "g", name: "", by: 1 }) === null);
  check("failed patch returns null", await repo.patch("r1", {}, 1) === null);
}

console.log("event store");
{
  const client = store();
  const repo = new ForwardEventRepository(client);
  const key = dedupeKey("r1", -100, 7);
  check("unseen key is not handled", await repo.alreadyHandled(key) === false);
  await repo.record({ routeId: "r1", dedupeKey: key, sourceChatId: -100, sourceMessageId: 7, destChatId: -200, status: "sent", attempts: 1, telegramMessageId: 55, error: "" });
  check("same key now blocked", await repo.alreadyHandled(key) === true);
  check("a different route is unaffected", await repo.alreadyHandled(dedupeKey("r2", -100, 7)) === false);
  check("count is exact", (await repo.count("r1")).exact === true && (await repo.count("r1")).value === 1);
  check("count scoped per route", (await repo.count("r2")).value === 0);
}
{
  const broken = { filter: async () => { throw new Error("down"); }, create: async () => { throw new Error("down"); } };
  const repo = new ForwardEventRepository(broken);
  check("unreadable store fails closed on duplicates", await repo.alreadyHandled("k") === true);
  check("unreadable store records nothing", await repo.record({ routeId: "r1", dedupeKey: "k", sourceChatId: -1, sourceMessageId: 1, destChatId: -2, status: "sent", attempts: 1, telegramMessageId: 0, error: "" }) === false);
  check("unreadable count is unverified", (await repo.count("r1")).exact === false);
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
