// Group language. Small on purpose: only the Phase 6 screens are translated so far, and
// the limitation is documented rather than implied away. An unknown value resolves to
// English, so a bad setting never produces empty output.

export type Lang = "en" | "bn" | "ar";

export const LANGUAGES: Lang[] = ["en", "bn", "ar"];

export function parseLang(value: unknown): Lang {
  const raw = String(value ?? "").trim().toLowerCase();
  return raw === "bn" || raw === "ar" ? raw : "en";
}

const EN: Record<string, string> = {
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
  owner_protected: "owner, protected",
};

const BN: Record<string, string> = {
  group_info: "গ্রুপের তথ্য",
  admins: "অ্যাডমিন",
  settings: "সেটিংস",
  stats: "পরিসংখ্যান",
  language: "ভাষা",
  status: "অবস্থা",
  members: "সদস্য",
  description: "বিবরণ",
  registered: "নিবন্ধিত",
  config_version: "কনফিগ সংস্করণ",
  features: "ফিচার",
  moderation: "মডারেশন",
  warnings: "সতর্কতা",
  filters: "ফিল্টার",
  welcome: "স্বাগতম",
  recent_actions: "সাম্প্রতিক অ্যাডমিন কাজ",
  unavailable: "পাওয়া যায়নি",
  unverified: "যাচাই হয়নি",
  none: "নেই",
  on: "চালু",
  off: "বন্ধ",
  dry: "ড্রাই",
  active: "সক্রিয়",
  disabled: "নিষ্ক্রিয়",
  bot_permissions: "বটের অনুমতি",
  custom_roles: "কাস্টম ভূমিকা",
  telegram_admins: "টেলিগ্রাম অ্যাডমিন",
  owner_protected: "মালিক, সুরক্ষিত",
};

const AR: Record<string, string> = {
  group_info: "معلومات المجموعة",
  admins: "المشرفون",
  settings: "الإعدادات",
  stats: "الإحصاءات",
  language: "اللغة",
  status: "الحالة",
  members: "الأعضاء",
  description: "الوصف",
  registered: "مسجّلة",
  config_version: "إصدار الإعدادات",
  features: "الميزات",
  moderation: "الإشراف",
  warnings: "التحذيرات",
  filters: "الفلاتر",
  welcome: "الترحيب",
  recent_actions: "آخر إجراءات المشرفين",
  unavailable: "غير متاح",
  unverified: "غير مُتحقَّق",
  none: "لا شيء",
  on: "مُفعّل",
  off: "مُعطّل",
  dry: "تجريبي",
  active: "نشط",
  disabled: "معطّل",
  bot_permissions: "صلاحيات البوت",
  custom_roles: "أدوار مخصّصة",
  telegram_admins: "مشرفو تيليجرام",
  owner_protected: "المالك، محمي",
};

export function t(lang: Lang, key: string): string {
  const table = lang === "bn" ? BN : lang === "ar" ? AR : EN;
  return table[key] ?? EN[key] ?? key;
}

/** Maps an internal mode value to a localised label. */
export function modeLabel(lang: Lang, value: string): string {
  return t(lang, value === "dry" ? "dry" : value === "active" ? "active" : "off");
}
