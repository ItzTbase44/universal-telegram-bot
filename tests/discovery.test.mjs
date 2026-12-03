import { discoveryAction } from "./.discovery.mjs";
import { parseLang, LANGUAGES, t } from "./.i18n.mjs";

let pass = 0, fail = 0;
const check = (n, c, d = "") => { if (c) { pass++; console.log(`  PASS ${n}`); } else { fail++; console.log(`  FAIL ${n} ${d}`); } };

// --- discovery decisions -----------------------------------------------------
check("promotion in a channel registers", discoveryAction("channel", "left", "administrator") === "register");
check("creation in a group registers", discoveryAction("supergroup", "left", "administrator") === "register");
check("being made creator registers", discoveryAction("channel", "administrator", "creator") === "register");
check("removal disconnects a channel", discoveryAction("channel", "administrator", "left") === "disconnect");
check("a kick disconnects a group", discoveryAction("supergroup", "administrator", "kicked") === "disconnect");
check("demotion to member disconnects", discoveryAction("group", "administrator", "member") === "disconnect");
check("private chat is ignored", discoveryAction("private", "left", "member") === "ignore");
check("plain membership is ignored", discoveryAction("supergroup", "left", "member") === "ignore");
check("no change is ignored", discoveryAction("channel", "administrator", "administrator") === "ignore");
check("restriction of a non-admin is ignored", discoveryAction("supergroup", "member", "restricted") === "ignore");
check("missing type is ignored", discoveryAction(undefined, "left", "administrator") === "ignore");

// --- arabic group language ---------------------------------------------------
check("arabic is a supported language", LANGUAGES.includes("ar"));
check("arabic parses", parseLang("ar") === "ar");
check("uppercase arabic parses", parseLang("AR") === "ar");
check("unknown falls back to english", parseLang("zz") === "en");
check("arabic has its own label", t("ar", "language") === "اللغة");
check("arabic settings label", t("ar", "settings") === "الإعدادات");
check("bengali still works", t("bn", "settings") === "সেটিংস");
check("english still works", t("en", "settings") === "Settings");
check("a missing key falls back to english", t("ar", "nonexistent_key") === "nonexistent_key");

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
