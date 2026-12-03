// Phase 6 tests: language, statistics honesty, admin roles, callback authorisation.
import { parseLang, t, modeLabel, LANGUAGES } from "./.i18n.mjs";
import { countRows, collectStats, formatCount, STAT_CAP } from "./.groupstats.mjs";
import { AdminRoleRepository, isGrantable, GRANTABLE_ROLES } from "./.adminroles.mjs";
import { authorizeCallback } from "./.callbackauth.mjs";

let pass = 0, fail = 0;
const check = (n, c, d = "") => { if (c) { pass++; console.log(`  PASS ${n}`); } else { fail++; console.log(`  FAIL ${n} ${d}`); } };

console.log("language");
check("en parses", parseLang("en") === "en");
check("bn parses", parseLang("bn") === "bn");
check("unknown falls back to en", parseLang("klingon") === "en");
check("missing falls back to en", parseLang(undefined) === "en");
check("uppercase is normalised", parseLang("BN") === "bn");
check("english string present", t("en", "group_info").length > 0);
check("bengali string differs", t("bn", "group_info") !== t("en", "group_info"));
check("unknown key returns the key, not empty", t("en", "no_such_key") === "no_such_key");
check("mode labels resolve", modeLabel("en", "dry") === "dry" && modeLabel("en", "weird") === "off");
check("three languages registered", LANGUAGES.length === 3 && LANGUAGES.includes("ar"));

console.log("statistics honesty");
{
  const client = { filter: async () => ({ items: [1, 2, 3], has_more: false }) };
  const stat = await countRows(client, { chat_id: -1 });
  check("complete read is exact", stat.exact === true && stat.value === 3);
}
{
  const client = { filter: async () => ({ items: [1, 2], has_more: true }) };
  const stat = await countRows(client, { chat_id: -1 });
  check("truncated read is not exact", stat.exact === false);
  check("truncated read reports a floor", stat.value === 2);
}
{
  const client = { filter: async () => ({ items: new Array(STAT_CAP).fill(0), has_more: false }) };
  const stat = await countRows(client, { chat_id: -1 });
  check("a read at the cap is treated as truncated", stat.exact === false);
}
{
  const client = { filter: async () => { throw new Error("storage down"); } };
  const stat = await countRows(client, { chat_id: -1 });
  check("a failed read is zero and not exact", stat.value === 0 && stat.exact === false);
}
{
  const exact = { filter: async () => ({ items: [1], has_more: false }) };
  const stats = await collectStats({ moderationEvents: exact, warnings: exact, filterEvents: exact, welcomeEvents: exact }, -1);
  check("all exact propagates", stats.allExact === true);
  const mixed = await collectStats({
    moderationEvents: exact, warnings: { filter: async () => ({ items: [1], has_more: true }) },
    filterEvents: exact, welcomeEvents: exact,
  }, -1);
  check("one truncated source makes the set unverified", mixed.allExact === false);
  check("format marks unverified", formatCount("en", { value: 200, exact: false }).includes("unverified"));
  check("format marks exact plainly", formatCount("en", { value: 7, exact: true }) === "7");
}

console.log("admin roles");
check("group_admin is grantable", isGrantable("group_admin"));
check("moderator is grantable", isGrantable("moderator"));
check("trusted is grantable", isGrantable("trusted"));
check("owner is NOT grantable", isGrantable("owner") === false);
check("super_admin is NOT grantable", isGrantable("super_admin") === false);
check("three grantable roles", GRANTABLE_ROLES.length === 3);
{
  const rows = [];
  const client = {
    filter: async (q) => ({ items: rows.filter((r) => r.chat_id === q.chat_id && r.user_id === (q.user_id ?? r.user_id) && r.active !== false) }),
    create: async (d) => { const row = { id: `a${rows.length + 1}`, ...d }; rows.push(row); return row; },
    update: async (id, d) => { const row = rows.find((r) => r.id === id); if (row) Object.assign(row, d); return row; },
  };
  const repo = new AdminRoleRepository(client);
  check("grant succeeds", await repo.grant(-1, 555, "moderator", 999) === true);
  check("row stored with chat scope", rows[0].chat_id === -1 && rows[0].user_id === 555);
  check("granting owner is refused", await repo.grant(-1, 556, "owner", 999) === false);
  check("refused grant wrote nothing", rows.length === 1);
  const listed = await repo.list(-1);
  check("list returns the role", listed.length === 1 && listed[0].role === "moderator");
  check("another group sees nothing", (await repo.list(-2)).length === 0);
  check("revoke succeeds", await repo.revoke(-1, 555) === true);
  check("revoked role disappears from list", (await repo.list(-1)).length === 0);
  check("revoking an unknown user is false", await repo.revoke(-1, 777) === false);
}

console.log("callback authorisation");
const auth = (over = {}) => authorizeCallback({
  callbackChatId: -100, currentChatId: -100, actorId: 222, ownerIds: [999],
  actorStatus: "administrator", groupRegistered: true, ...over,
});

check("admin in the right chat is allowed", auth().allowed === true);
check("forged chat id is refused", auth({ callbackChatId: -200 }).allowed === false);
check("cross-group attack names the reason",
  auth({ callbackChatId: -200 }).reason.includes("different chat"));
check("missing current chat is refused", auth({ currentChatId: null }).allowed === false);
check("missing callback chat is refused", auth({ callbackChatId: null }).allowed === false);
check("unverified actor is refused", auth({ actorStatus: null }).allowed === false);
check("unregistered group is refused", auth({ groupRegistered: false }).allowed === false);
check("plain member is refused", auth({ actorStatus: "member" }).allowed === false);
check("restricted member is refused", auth({ actorStatus: "restricted" }).allowed === false);
check("creator is allowed", auth({ actorStatus: "creator" }).allowed === true);
check("owner is allowed even as a plain member",
  auth({ actorId: 999, actorStatus: "member" }).allowed === true);
check("owner still needs the right chat",
  auth({ actorId: 999, callbackChatId: -200 }).allowed === false);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
