// src/lib/i18n.ts
var LANGUAGES = ["en", "bn", "ar"];
function parseLang(value) {
  const raw = String(value ?? "").trim().toLowerCase();
  return raw === "bn" || raw === "ar" ? raw : "en";
}
var EN = {
  group_info: "Group information",
  admins: "Administrators",
  settings: "Settings",
  stats: "Statistics",
  language: "Language",
  status: "Status",
  members: "Members",
  description: "Description",
  registered: "Registered",
  config_version: "Config version",
  features: "Features",
  moderation: "Moderation",
  warnings: "Warnings",
  filters: "Filters",
  welcome: "Welcome",
  recent_actions: "Recent admin actions",
  unavailable: "unavailable",
  unverified: "unverified",
  none: "none",
  on: "on",
  off: "off",
  dry: "dry",
  active: "active",
  disabled: "disabled",
  bot_permissions: "Bot permissions",
  custom_roles: "Custom roles",
  telegram_admins: "Telegram administrators",
  owner_protected: "owner, protected"
};
var BN = {
  group_info: "\u0997\u09CD\u09B0\u09C1\u09AA\u09C7\u09B0 \u09A4\u09A5\u09CD\u09AF",
  admins: "\u0985\u09CD\u09AF\u09BE\u09A1\u09AE\u09BF\u09A8",
  settings: "\u09B8\u09C7\u099F\u09BF\u0982\u09B8",
  stats: "\u09AA\u09B0\u09BF\u09B8\u0982\u0996\u09CD\u09AF\u09BE\u09A8",
  language: "\u09AD\u09BE\u09B7\u09BE",
  status: "\u0985\u09AC\u09B8\u09CD\u09A5\u09BE",
  members: "\u09B8\u09A6\u09B8\u09CD\u09AF",
  description: "\u09AC\u09BF\u09AC\u09B0\u09A3",
  registered: "\u09A8\u09BF\u09AC\u09A8\u09CD\u09A7\u09BF\u09A4",
  config_version: "\u0995\u09A8\u09AB\u09BF\u0997 \u09B8\u0982\u09B8\u09CD\u0995\u09B0\u09A3",
  features: "\u09AB\u09BF\u099A\u09BE\u09B0",
  moderation: "\u09AE\u09A1\u09BE\u09B0\u09C7\u09B6\u09A8",
  warnings: "\u09B8\u09A4\u09B0\u09CD\u0995\u09A4\u09BE",
  filters: "\u09AB\u09BF\u09B2\u09CD\u099F\u09BE\u09B0",
  welcome: "\u09B8\u09CD\u09AC\u09BE\u0997\u09A4\u09AE",
  recent_actions: "\u09B8\u09BE\u09AE\u09CD\u09AA\u09CD\u09B0\u09A4\u09BF\u0995 \u0985\u09CD\u09AF\u09BE\u09A1\u09AE\u09BF\u09A8 \u0995\u09BE\u099C",
  unavailable: "\u09AA\u09BE\u0993\u09AF\u09BC\u09BE \u09AF\u09BE\u09AF\u09BC\u09A8\u09BF",
  unverified: "\u09AF\u09BE\u099A\u09BE\u0987 \u09B9\u09AF\u09BC\u09A8\u09BF",
  none: "\u09A8\u09C7\u0987",
  on: "\u099A\u09BE\u09B2\u09C1",
  off: "\u09AC\u09A8\u09CD\u09A7",
  dry: "\u09A1\u09CD\u09B0\u09BE\u0987",
  active: "\u09B8\u0995\u09CD\u09B0\u09BF\u09AF\u09BC",
  disabled: "\u09A8\u09BF\u09B7\u09CD\u0995\u09CD\u09B0\u09BF\u09AF\u09BC",
  bot_permissions: "\u09AC\u099F\u09C7\u09B0 \u0985\u09A8\u09C1\u09AE\u09A4\u09BF",
  custom_roles: "\u0995\u09BE\u09B8\u09CD\u099F\u09AE \u09AD\u09C2\u09AE\u09BF\u0995\u09BE",
  telegram_admins: "\u099F\u09C7\u09B2\u09BF\u0997\u09CD\u09B0\u09BE\u09AE \u0985\u09CD\u09AF\u09BE\u09A1\u09AE\u09BF\u09A8",
  owner_protected: "\u09AE\u09BE\u09B2\u09BF\u0995, \u09B8\u09C1\u09B0\u0995\u09CD\u09B7\u09BF\u09A4"
};
var AR = {
  group_info: "\u0645\u0639\u0644\u0648\u0645\u0627\u062A \u0627\u0644\u0645\u062C\u0645\u0648\u0639\u0629",
  admins: "\u0627\u0644\u0645\u0634\u0631\u0641\u0648\u0646",
  settings: "\u0627\u0644\u0625\u0639\u062F\u0627\u062F\u0627\u062A",
  stats: "\u0627\u0644\u0625\u062D\u0635\u0627\u0621\u0627\u062A",
  language: "\u0627\u0644\u0644\u063A\u0629",
  status: "\u0627\u0644\u062D\u0627\u0644\u0629",
  members: "\u0627\u0644\u0623\u0639\u0636\u0627\u0621",
  description: "\u0627\u0644\u0648\u0635\u0641",
  registered: "\u0645\u0633\u062C\u0651\u0644\u0629",
  config_version: "\u0625\u0635\u062F\u0627\u0631 \u0627\u0644\u0625\u0639\u062F\u0627\u062F\u0627\u062A",
  features: "\u0627\u0644\u0645\u064A\u0632\u0627\u062A",
  moderation: "\u0627\u0644\u0625\u0634\u0631\u0627\u0641",
  warnings: "\u0627\u0644\u062A\u062D\u0630\u064A\u0631\u0627\u062A",
  filters: "\u0627\u0644\u0641\u0644\u0627\u062A\u0631",
  welcome: "\u0627\u0644\u062A\u0631\u062D\u064A\u0628",
  recent_actions: "\u0622\u062E\u0631 \u0625\u062C\u0631\u0627\u0621\u0627\u062A \u0627\u0644\u0645\u0634\u0631\u0641\u064A\u0646",
  unavailable: "\u063A\u064A\u0631 \u0645\u062A\u0627\u062D",
  unverified: "\u063A\u064A\u0631 \u0645\u064F\u062A\u062D\u0642\u064E\u0651\u0642",
  none: "\u0644\u0627 \u0634\u064A\u0621",
  on: "\u0645\u064F\u0641\u0639\u0651\u0644",
  off: "\u0645\u064F\u0639\u0637\u0651\u0644",
  dry: "\u062A\u062C\u0631\u064A\u0628\u064A",
  active: "\u0646\u0634\u0637",
  disabled: "\u0645\u0639\u0637\u0651\u0644",
  bot_permissions: "\u0635\u0644\u0627\u062D\u064A\u0627\u062A \u0627\u0644\u0628\u0648\u062A",
  custom_roles: "\u0623\u062F\u0648\u0627\u0631 \u0645\u062E\u0635\u0651\u0635\u0629",
  telegram_admins: "\u0645\u0634\u0631\u0641\u0648 \u062A\u064A\u0644\u064A\u062C\u0631\u0627\u0645",
  owner_protected: "\u0627\u0644\u0645\u0627\u0644\u0643\u060C \u0645\u062D\u0645\u064A"
};
function t(lang, key) {
  const table = lang === "bn" ? BN : lang === "ar" ? AR : EN;
  return table[key] ?? EN[key] ?? key;
}
function modeLabel(lang, value) {
  return t(lang, value === "dry" ? "dry" : value === "active" ? "active" : "off");
}
export {
  LANGUAGES,
  modeLabel,
  parseLang,
  t
};
