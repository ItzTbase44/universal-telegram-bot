// NEXUS COMMUNITY: doctor rules, directory filtering and screen rendering.
import {
  evaluateDoctor, doctorHeadline, requiredCapabilities, isAdminRights, CAPABILITY_FEATURES,
} from "./.doctor.mjs";
import {
  filterCommunities, pageOf, rightsFrom, renderList, renderCommunity, renderDoctor, labelsFor, uiLang, parseKind,
} from "./.communities.mjs";

let pass = 0, fail = 0;
const check = (n, c, d = "") => { if (c) { pass++; console.log(`  PASS ${n}`); } else { fail++; console.log(`  FAIL ${n} ${d}`); } };

const adminAll = {
  status: "administrator",
  can_send_messages: true, can_delete_messages: true, can_restrict_members: true,
  can_invite_users: true, can_pin_messages: true, can_manage_topics: true,
};

// --- doctor: presence and admin ---------------------------------------------
const absent = evaluateDoctor({ chatType: "supergroup", bot: null, user: adminAll });
check("a missing bot is reported as absent", absent.botPresent === false);
check("a missing bot is not an administrator", absent.botAdmin === false);
check("a missing bot fails the report", absent.ok === false);
check("a missing bot gets an add-the-bot fix", absent.fixes[0].includes("Add the bot"));

const plainMember = evaluateDoctor({ chatType: "supergroup", bot: { status: "member", can_send_messages: true }, user: adminAll });
check("a plain member is present but not admin", plainMember.botPresent === true && plainMember.botAdmin === false);
check("a plain member is told to promote", plainMember.fixes.some((f) => f.includes("Promote")));
check("a plain member misses destructive rights", plainMember.missing.includes("delete_messages"));

// --- doctor: administrators can always post ---------------------------------
const adminNoFlag = evaluateDoctor({ chatType: "supergroup", bot: { status: "administrator", can_delete_messages: true }, user: adminAll });
check("an administrator can send even without the flag", adminNoFlag.missing.includes("send_messages") === false);
const restricted = evaluateDoctor({ chatType: "supergroup", bot: { status: "restricted", can_send_messages: false, can_delete_messages: true }, user: adminAll });
check("a restricted bot is reported as unable to send", restricted.missing.includes("send_messages"));
check("a restricted bot is told to unmute", restricted.fixes.some((f) => f.includes("unmute")));

// --- doctor: full rights -----------------------------------------------------
const healthy = evaluateDoctor({ chatType: "supergroup", bot: adminAll, user: adminAll });
check("full rights pass", healthy.ok === true);
check("full rights report nothing missing", healthy.missing.length === 0);
check("full rights headline says granted", doctorHeadline(healthy) === "all permissions granted");
check("healthy report lists granted capabilities", healthy.granted.includes("delete_messages"));

// --- doctor: one missing right maps to features ------------------------------
const partial = { ...adminAll, can_delete_messages: false };
const partialReport = evaluateDoctor({ chatType: "supergroup", bot: partial, user: adminAll });
check("a missing right fails the report", partialReport.ok === false);
check("only the missing right is listed", partialReport.missing.length === 1 && partialReport.missing[0] === "delete_messages");
check("the affected feature is named", partialReport.affected[0].features.includes("anti-spam"));
check("the fix names the right", partialReport.fixes.some((f) => f.includes("Delete messages")));
check("headline counts the gap", doctorHeadline(partialReport).includes("1 permission"));

// --- doctor: channels --------------------------------------------------------
check("channels require posting rights", requiredCapabilities("channel").includes("post_messages"));
check("channels do not require pinning", requiredCapabilities("channel").includes("pin_messages") === false);
const channelOk = evaluateDoctor({ chatType: "channel", bot: { status: "administrator", can_post_messages: true, can_edit_messages: true, can_delete_messages: true, can_invite_users: true }, user: adminAll });
check("a fully righted channel passes", channelOk.ok === true);
const channelBad = evaluateDoctor({ chatType: "channel", bot: { status: "administrator", can_delete_messages: true, can_invite_users: true }, user: adminAll });
check("a channel without posting rights fails", channelBad.missing.includes("post_messages"));
check("the studio is named as affected", channelBad.affected.find((a) => a.capability === "post_messages").features.includes("content studio"));

// --- doctor: creator holds everything ---------------------------------------
const creator = evaluateDoctor({ chatType: "supergroup", bot: { status: "creator" }, user: adminAll });
check("a creator implicitly holds every right", creator.missing.length === 0);
check("creator counts as admin", isAdminRights({ status: "creator" }) === true);
check("member is not admin", isAdminRights({ status: "member" }) === false);
check("kicked is not admin", isAdminRights({ status: "kicked" }) === false);

// --- doctor: non-admin caller ------------------------------------------------
const notAdminUser = evaluateDoctor({ chatType: "supergroup", bot: adminAll, user: { status: "member" } });
check("a non-admin caller is flagged", notAdminUser.userAdmin === false);
check("the caller is told only admins can change settings", notAdminUser.fixes.some((f) => f.includes("Only a Telegram administrator")));
check("every capability has at least one affected feature", Object.values(CAPABILITY_FEATURES).every((v) => Array.isArray(v) && v.length > 0));

// --- rights parsing ----------------------------------------------------------
const parsed = rightsFrom({ status: "administrator", can_delete_messages: true, can_pin_messages: "yes", junk: 1 });
check("rights parse booleans", parsed.can_delete_messages === true);
check("non-boolean rights are not invented", parsed.can_pin_messages === undefined);
check("rights of nothing are null", rightsFrom(null) === null);

// --- directory ---------------------------------------------------------------
const rows = [
  { chatId: -1, title: "News Room", chatType: "supergroup", status: "active", memberCount: 12, permissionsOk: true, language: "en", configVersion: null, features: ["anti-spam"] },
  { chatId: -2, title: "Study Group", chatType: "group", status: "active", memberCount: null, permissionsOk: false, language: "bn", configVersion: null, features: [] },
  { chatId: -3, title: "News Channel", chatType: "channel", status: "active", memberCount: null, permissionsOk: true, language: "en", configVersion: 2, features: ["post monitoring"] },
];
check("all returns every row", filterCommunities(rows, "all").length === 3);
check("group kind excludes channels", filterCommunities(rows, "group").every((r) => r.chatType !== "channel"));
check("channel kind returns only channels", filterCommunities(rows, "channel").length === 1);
check("search is case-insensitive", filterCommunities(rows, "all", "news").length === 2);
check("search with no match is empty", filterCommunities(rows, "all", "zzz").length === 0);
check("favorites filter uses ids", filterCommunities(rows, "fav", "", [-2]).map((r) => r.chatId).join() === "-2");
check("attention returns only permission problems", filterCommunities(rows, "attention").map((r) => r.chatId).join() === "-2");
check("unknown kind falls back to all", parseKind("bogus") === "all");

// --- pagination --------------------------------------------------------------
const many = Array.from({ length: 12 }, (_, i) => ({ ...rows[0], chatId: -100 - i, title: `C${i}` }));
check("page 1 holds five", pageOf(many, 1).slice.length === 5);
check("page 3 holds the remainder", pageOf(many, 3).slice.length === 2);
check("page count is ceil", pageOf(many, 1).pages === 3);
check("page clamps high", pageOf(many, 99).page === 3);
check("page clamps low", pageOf(many, -4).page === 1);

// --- rendering ---------------------------------------------------------------
const list = renderList("en", rows, "all", 1, [-1]);
check("list shows the title", list.text.includes("NEXUS COMMUNITY"));
check("list marks a favorite", list.text.includes("⭐ News Room"));
check("list flags a permission problem", list.text.includes("⚠️"));
check("list offers connect links", JSON.stringify(list.buttons).includes("startgroup=true"));
check("empty directory says so", renderList("en", [], "all", 1).text.includes("No communities yet"));
check("callback data stays short", JSON.stringify(list.buttons).length < 3000);

const community = renderCommunity("en", rows[0], healthy, false);
check("community shows the real id", community.text.includes("-1"));
check("community shows the member count", community.text.includes("12"));
check("community refuses to invent an unknown count", renderCommunity("en", rows[1], null, false).text.includes("not available"));
check("community offers the doctor", JSON.stringify(community.buttons).includes("cm:d:-1"));

const doctorScreen = renderDoctor("en", rows[0], partialReport);
check("doctor screen names the missing right", doctorScreen.text.includes("delete_messages"));
check("doctor screen lists affected features", doctorScreen.text.includes("anti-spam"));
check("doctor screen offers a refresh", JSON.stringify(doctorScreen.buttons).includes("cm:d:-1"));
check("doctor screen never claims ok when rights are missing", doctorScreen.text.includes("1 permission(s) missing") === false && doctorScreen.text.includes("delete_messages"));

// --- localization ------------------------------------------------------------
check("arabic resolves", uiLang("ar-SA") === "ar");
check("bengali resolves", uiLang("bn") === "bn");
check("unknown resolves to english", uiLang("de") === "en");
check("arabic labels differ", labelsFor("ar").title !== labelsFor("en").title);
check("bengali labels differ", labelsFor("bn").favorites !== labelsFor("en").favorites);
check("every language has the denial text", ["en", "bn", "ar"].every((l) => labelsFor(l).denied.length > 0));

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
