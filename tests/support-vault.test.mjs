// SUPPORT and VAULT: pure logic plus repositories against a fake client.
import {
  SupportRepository, parseTicketStatus, parsePriority, nextStatus, appendMessage, mapTicket, isOpenStatus, parseThread,
} from "./.support.mjs";
import {
  VaultRepository, parseCategory, humanSize, matches, mapFile, isCategory,
} from "./.vault.mjs";

let pass = 0, fail = 0;
function check(name, ok, extra) {
  if (ok) { pass += 1; console.log("  PASS " + name); }
  else { fail += 1; console.log("  FAIL " + name, extra ?? ""); }
}

console.log("support logic");
check("status parses", parseTicketStatus("IN_PROGRESS") === "IN_PROGRESS");
check("unknown status is OPEN", parseTicketStatus("NOPE") === "OPEN");
check("priority parses", parsePriority("HIGH") === "HIGH");
check("unknown priority is NORMAL", parsePriority("URGENT") === "NORMAL");
check("open status detection", isOpenStatus("WAITING_FOR_USER") && !isOpenStatus("RESOLVED") && !isOpenStatus("CLOSED"));

check("open to in progress", nextStatus("OPEN", "start") === "IN_PROGRESS");
check("closed cannot start", nextStatus("CLOSED", "start") === null);
check("in progress to waiting", nextStatus("IN_PROGRESS", "wait") === "WAITING_FOR_USER");
check("resolved cannot wait", nextStatus("RESOLVED", "wait") === null);
check("waiting to resolved", nextStatus("WAITING_FOR_USER", "resolve") === "RESOLVED");
check("closed cannot resolve", nextStatus("CLOSED", "resolve") === null);
check("resolved can reopen", nextStatus("RESOLVED", "reopen") === "OPEN");
check("closed can reopen", nextStatus("CLOSED", "reopen") === "OPEN");
check("open cannot reopen", nextStatus("OPEN", "reopen") === null);
check("anything can close", nextStatus("OPEN", "close") === "CLOSED" && nextStatus("CLOSED", "close") === null);

const thread = appendMessage([], { at: "t1", actorId: 1, body: "hello", internal: false });
check("thread appends", thread.length === 1);
let big = [];
for (let i = 0; i < 45; i += 1) big = appendMessage(big, { at: `t${i}`, actorId: 1, body: `m${i}`, internal: false });
check("thread is capped", big.length === 40);
check("cap keeps the newest", big[big.length - 1].body === "m44");
check("parseThread survives bad json", parseThread("{not json").length === 0);
check("parseThread reads entries", parseThread(JSON.stringify(thread)).length === 1);
check("mapTicket defaults safely", mapTicket({ id: "x", user_id: 5 }).status === "OPEN");

const tickets = [];
const ticketClient = {
  filter: async (q) => ({ items: tickets.filter((t) => (q.id ? t.id === q.id : q.user_id ? t.user_id === q.user_id : true)) }),
  create: async (data) => { const row = { ...data, id: "t" + (tickets.length + 1), created_date: "2026-12-05T00:00:00.000Z" }; tickets.push(row); return row; },
  update: async (id, data) => { const row = tickets.find((t) => t.id === id); Object.assign(row, data); return row; },
};
const repo = new SupportRepository(ticketClient);
const created = await repo.create({ userId: 7, subject: "Test", body: "first message" });
check("ticket created open", created?.status === "OPEN");
check("first message in thread", created.thread.length === 1);
check("ticket readable", (await repo.get(created.id))?.subject === "Test");
check("user listing", (await repo.byUser(7)).length === 1);
check("other user has none", (await repo.byUser(8)).length === 0);
check("queue lists open", (await repo.queue()).length === 1);
check("append works", await repo.append(created.id, { at: "t2", actorId: 9, body: "reply", internal: false }));
check("append persisted", (await repo.get(created.id)).thread.length === 2);
check("status written", await repo.setStatus(created.id, "RESOLVED"));
check("status verified", await repo.verifyStatus(created.id, "RESOLVED"));
check("resolved leaves the queue", (await repo.queue()).length === 0);
check("assign works", await repo.assign(created.id, 9));
check("assign sets in progress", (await repo.get(created.id)).status === "IN_PROGRESS");

const brokenTicketClient = { filter: async () => { throw new Error("down"); }, create: async () => { throw new Error("down"); }, update: async () => { throw new Error("down"); } };
const brokenRepo = new SupportRepository(brokenTicketClient);
check("unreadable store yields no tickets", (await brokenRepo.byUser(7)).length === 0);
check("unreadable store yields no queue", (await brokenRepo.queue()).length === 0);
check("failed create returns null", (await brokenRepo.create({ userId: 7, subject: "s", body: "b" })) === null);
check("failed append returns false", (await brokenRepo.append("x", { at: "t", actorId: 1, body: "b", internal: false })) === false);
check("failed status returns false", (await brokenRepo.setStatus("x", "CLOSED")) === false);
check("verify on missing ticket is false", (await brokenRepo.verifyStatus("x", "CLOSED")) === false);

console.log("vault logic");
check("category parses", parseCategory("images") === "images");
check("unknown category is other", parseCategory("bogus") === "other");
check("isCategory guards", isCategory("audio") && !isCategory("nope"));
check("humanSize bytes", humanSize(512) === "512 B");
check("humanSize kb", humanSize(2048) === "2.0 KB");
check("humanSize mb", humanSize(3 * 1024 * 1024) === "3.0 MB");
check("humanSize unknown", humanSize(0) === "unknown size");
const sample = mapFile({ id: "f1", tenant_chat_id: -100, owner_user_id: 7, name: "Report.pdf", tags: "finance", category: "documents" });
check("name match", matches(sample, "report"));
check("tag match", matches(sample, "finan"));
check("empty term matches", matches(sample, "  "));
check("miss does not match", !matches(sample, "video"));

const files = [];
const vaultClient = {
  filter: async (q) => ({ items: files.filter((f) => (q.id ? f.id === q.id : f.tenant_chat_id === q.tenant_chat_id)) }),
  create: async (data) => { const row = { ...data, id: "f" + (files.length + 1), created_date: "2026-12-05T00:00:00.000Z" }; files.push(row); return row; },
  update: async (id, data) => { const row = files.find((f) => f.id === id); Object.assign(row, data); return row; },
};
const vault = new VaultRepository(vaultClient);
const registered = await vault.register({ tenantChatId: -100, ownerUserId: 7, fileId: "AgAD", fileUniqueId: "uniq1", name: "Report.pdf", category: "documents", size: 2048, mime: "application/pdf", tags: "finance" });
check("file registered", registered?.name === "Report.pdf");
check("duplicate detected", (await vault.findDuplicate(-100, "uniq1"))?.id === registered.id);
check("no duplicate for new ref", (await vault.findDuplicate(-100, "uniq2")) === null);
check("listed in tenant", (await vault.list(-100)).length === 1);
check("other tenant is isolated", (await vault.list(-200)).length === 0);
check("search by tag", (await vault.search(-100, "finance")).length === 1);
check("search by category", (await vault.search(-100, "", "documents")).length === 1);
check("search miss", (await vault.search(-100, "nope")).length === 0);
check("rename works", await vault.rename(registered.id, "Q4.pdf"));
check("rename persisted", (await vault.get(registered.id)).name === "Q4.pdf");
check("tags set", await vault.setTags(registered.id, "q4,finance"));
check("move works", await vault.move(registered.id, "other"));
check("moved category", (await vault.get(registered.id)).category === "other");
check("soft delete", await vault.remove(registered.id));
check("deleted file leaves listing", (await vault.list(-100)).length === 0);
check("deleted file keeps its row", (await vault.get(registered.id))?.status === "DELETED");
check("count excludes deleted", (await vault.count(-100)).value === 0);
check("count is exact when under the cap", (await vault.count(-100)).exact === true);

const brokenVaultClient = { filter: async () => { throw new Error("down"); }, create: async () => { throw new Error("down"); }, update: async () => { throw new Error("down"); } };
const brokenVault = new VaultRepository(brokenVaultClient);
check("unreadable vault lists nothing", (await brokenVault.list(-100)).length === 0);
check("failed register returns null", (await brokenVault.register({ tenantChatId: -100, ownerUserId: 1, fileId: "a", fileUniqueId: "b", name: "n", category: "other" })) === null);
check("failed rename returns false", (await brokenVault.rename("x", "y")) === false);
check("failed delete returns false", (await brokenVault.remove("x")) === false);
check("failed count is not exact", (await brokenVault.count(-100)).exact === false);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
