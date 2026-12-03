// src/lib/i18n.ts
var LANGUAGES = ["en", "bn"];
function parseLang(value) {
  return String(value ?? "").trim().toLowerCase() === "bn" ? "bn" : "en";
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
function t(lang, key) {
  const table = lang === "bn" ? BN : EN;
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
