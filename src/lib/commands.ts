// Central command registry.
//
// The Telegram menu used to drift from the code because commands were registered by hand.
// This file is the single source of truth: what exists, who may see it, and how it reads in
// each language. The menu is pushed to Telegram at deploy time and on demand, never per update.
//
// Visibility is not authorization. Every handler still verifies access on its own.

export type CommandScope = "private" | "group" | "groupAdmin" | "owner";
export type CommandLanguage = "en" | "bn" | "ar";

export interface CommandSpec {
  name: string;
  scope: CommandScope[];
  description: Record<CommandLanguage, string>;
}

const c = (
  name: string,
  scope: CommandScope[],
  en: string,
  bn: string,
  ar: string,
): CommandSpec => ({ name, scope, description: { en, bn, ar } });

/**
 * Every command the production build actually registers. A command absent from this list is
 * either not implemented or deliberately hidden, and the menu will not advertise it.
 */
export const COMMAND_REGISTRY: CommandSpec[] = [
  // Private
  c("start", ["private"], "Launch NEXUS Super Bot", "NEXUS সুপার বট চালু করুন", "تشغيل بوت نكسس"),
  c("menu", ["private"], "Open the main control center", "মূল কন্ট্রোল সেন্টার খুলুন", "فتح مركز التحكم"),
  c("help", ["private", "group"], "Help and available commands", "সহায়তা ও কমান্ড তালিকা", "المساعدة والأوامر"),
  c("communities", ["private"], "My communities", "আমার কমিউনিটি", "مجتمعاتي"),
  c("groups", ["private", "owner"], "Connected groups", "সংযুক্ত গ্রুপ", "المجموعات المتصلة"),
  c("channels", ["private", "owner"], "Connected channels", "সংযুক্ত চ্যানেল", "القنوات المتصلة"),
  c("addchannel", ["private", "owner"], "Connect a channel", "চ্যানেল সংযুক্ত করুন", "ربط قناة"),
  c("config", ["private", "groupAdmin"], "Community configuration", "কমিউনিটি কনফিগ", "إعدادات المجتمع"),
  c("permissions", ["private", "groupAdmin"], "Permission Doctor", "পারমিশন ডক্টর", "طبيب الصلاحيات"),
  c("ai", ["groupAdmin"], "AI assistant and proposals", "এআই সহায়ক ও প্রস্তাব", "المساعد الذكي والمقترحات"),
  c("owners", ["owner"], "Permanent super owners", "স্থায়ী সুপার মালিক", "المالكون الدائمون"),
  c("addowner", ["owner"], "Delegate a global owner", "গ্লোবাল মালিক নিয়োগ", "تفويض مالك عام"),
  c("removeowner", ["owner"], "Revoke a delegated owner", "গ্লোবাল মালিক বাতিল", "إلغاء مالك عام"),
  c("premium", ["owner"], "Show your entitlements", "আপনার সুবিধা", "امتيازاتك"),
  c("grantpremium", ["owner"], "Grant lifetime premium", "লাইফটাইম প্রিমিয়াম দিন", "منح بريميوم دائم"),
  c("revokepremium", ["owner"], "Revoke premium", "প্রিমিয়াম বাতিল", "إلغاء بريميوم"),
  c("setrole", ["owner"], "Assign a platform role", "প্ল্যাটফর্ম ভূমিকা দিন", "تعيين دور المنصة"),
  c("support", ["private"], "Support tickets", "সহায়তা টিকিট", "تذاكر الدعم"),
  c("vault", ["private"], "File vault", "ফাইল ভল্ট", "خزنة الملفات"),
  c("tickets", ["owner"], "Support queue summary", "সহায়তা সারি", "ملخص قائمة الدعم"),
  c("insight", ["owner"], "Evidence-based reports", "প্রমাণভিত্তিক রিপোর্ট", "تقارير مبنية على الأدلة"),
  c("flow", ["groupAdmin"], "Event-driven automations", "ইভেন্ট-চালিত অটোমেশন", "أتمتة مدفوعة بالأحداث"),
  c("studio", ["owner"], "Compose and publish a post", "পোস্ট লিখুন ও প্রকাশ করুন", "كتابة منشور ونشره"),
  c("roles", ["owner"], "Role matrix", "রোল ম্যাট্রিক্স", "مصفوفة الأدوار"),
  c("relay", ["groupAdmin", "owner"], "Auto forwarding control center", "অটো ফরওয়ার্ডিং কেন্দ্র", "مركز التحويل التلقائي"),
  c("guard", ["groupAdmin"], "Security center", "নিরাপত্তা কেন্দ্র", "مركز الأمان"),
  c("gate", ["groupAdmin"], "Join requests and approval", "জয়েন রিকোয়েস্ট ও অনুমোদন", "طلبات الانضمام والموافقة"),
  c("dna", ["private", "groupAdmin"], "Community DNA and history", "কমিউনিটি DNA ও ইতিহাস", "الحمض الرقمي والسجل"),
  c("settings", ["private", "groupAdmin"], "Settings", "সেটিংস", "الإعدادات"),
  c("id", ["private"], "Show Telegram identifiers", "টেলিগ্রাম আইডি দেখুন", "عرض المعرّفات"),
  c("cancel", ["private"], "Cancel the current operation", "বর্তমান কাজ বাতিল", "إلغاء العملية"),

  // Groups
  c("rules", ["group", "groupAdmin"], "Community rules", "কমিউনিটি নিয়ম", "قواعد المجتمع"),
  c("appeal", ["group"], "Appeal a moderation action", "মডারেশনের বিরুদ্ধে আপিল", "الاعتراض على إجراء"),
  c("register", ["groupAdmin"], "Register this community", "এই কমিউনিটি নিবন্ধন করুন", "تسجيل هذا المجتمع"),
  c("welcome", ["groupAdmin"], "Welcome settings", "স্বাগতম সেটিংস", "إعدادات الترحيب"),
  c("goodbye", ["groupAdmin"], "Goodbye settings", "বিদায় সেটিংস", "إعدادات الوداع"),
  c("setrules", ["groupAdmin"], "Set the community rules", "নিয়ম নির্ধারণ করুন", "تعيين القواعد"),
  c("setlang", ["groupAdmin"], "Community language", "কমিউনিটির ভাষা", "لغة المجتمع"),
  c("topics", ["groupAdmin"], "Forum topic manager", "ফোরাম টপিক ম্যানেজার", "مدير مواضيع المنتدى"),
  c("templates", ["groupAdmin"], "Guided templates", "গাইডেড টেমপ্লেট", "القوالب الموجّهة"),
  c("antispam", ["groupAdmin"], "Anti-spam settings", "অ্যান্টি-স্প্যাম সেটিংস", "إعدادات مكافحة السبام"),
  c("filters", ["groupAdmin"], "Content filters", "কনটেন্ট ফিল্টার", "فلاتر المحتوى"),
  c("warnings", ["groupAdmin"], "Member warnings", "সদস্য সতর্কতা", "تحذيرات الأعضاء"),
  c("moderation", ["groupAdmin"], "Moderation settings", "মডারেশন সেটিংস", "إعدادات الإشراف"),
  c("history", ["groupAdmin"], "Recent moderation history", "সাম্প্রতিক মডারেশন", "سجل الإشراف"),
  c("appeals", ["groupAdmin"], "Pending appeals", "অপেক্ষমাণ আপিল", "الاعتراضات المعلّقة"),
  c("groupinfo", ["groupAdmin"], "Community information", "কমিউনিটি তথ্য", "معلومات المجتمع"),
  c("admins", ["groupAdmin"], "Administrators", "অ্যাডমিনগণ", "المشرفون"),
  c("groupstats", ["groupAdmin"], "Community statistics", "কমিউনিটি পরিসংখ্যান", "إحصاءات المجتمع"),
  c("warn", ["groupAdmin"], "Warn a member", "সদস্যকে সতর্ক করুন", "تحذير عضو"),
  c("unwarn", ["groupAdmin"], "Remove a warning", "সতর্কতা প্রত্যাহার", "إلغاء تحذير"),
  c("mute", ["groupAdmin"], "Mute a member", "সদস্য মিউট করুন", "كتم عضو"),
  c("unmute", ["groupAdmin"], "Unmute a member", "মিউট প্রত্যাহার", "إلغاء الكتم"),
  c("kick", ["groupAdmin"], "Remove a member", "সদস্য অপসারণ", "إزالة عضو"),
  c("ban", ["groupAdmin"], "Ban a member", "সদস্য নিষিদ্ধ করুন", "حظر عضو"),
  c("unban", ["groupAdmin"], "Lift a ban", "নিষেধাজ্ঞা প্রত্যাহার", "رفع الحظر"),

  // Owner, private chats only
  c("admin", ["owner"], "Global Owner Console", "গ্লোবাল ওনার কনসোল", "لوحة المالك"),
  c("health", ["owner"], "System health", "সিস্টেম স্বাস্থ্য", "صحة النظام"),
  c("status", ["owner"], "System status", "সিস্টেম অবস্থা", "حالة النظام"),
  c("logs", ["owner"], "Audit history", "অডিট ইতিহাস", "سجل التدقيق"),
  c("actions", ["owner"], "Action journal", "অ্যাকশন জার্নাল", "سجل الإجراءات"),
  c("sync", ["owner"], "Synchronize the command menu", "কমান্ড মেনু সিঙ্ক", "مزامنة قائمة الأوامر"),
  c("reliability", ["owner"], "Reliability center", "রিলায়াবিলিটি সেন্টার", "مركز الموثوقية"),
  c("panel", ["owner"], "Owner panel", "ওনার প্যানেল", "لوحة التحكم"),
];

export function commandsFor(scope: CommandScope): CommandSpec[] {
  return COMMAND_REGISTRY.filter((spec) => spec.scope.includes(scope));
}

export interface TelegramCommand {
  command: string;
  description: string;
}

/** Telegram caps a scope at 100 commands and a description at 256 characters. */
export function toTelegramCommands(scope: CommandScope, language: CommandLanguage): TelegramCommand[] {
  return commandsFor(scope)
    .slice(0, 100)
    .map((spec) => ({
      command: spec.name,
      description: spec.description[language].slice(0, 256),
    }));
}

export interface CommandsApi {
  setMyCommands: (
    commands: TelegramCommand[],
    other?: { scope?: unknown; language_code?: string },
  ) => Promise<unknown>;
  getMyCommands: (other?: { scope?: unknown; language_code?: string }) => Promise<TelegramCommand[]>;
  deleteMyCommands: (other?: { scope?: unknown; language_code?: string }) => Promise<unknown>;
}

export interface SyncTarget {
  label: string;
  scope: unknown;
  scopeKey: string;
  language: string;
}

/** The scopes that must be kept in step. Language "" is Telegram's fallback. */
export function syncTargets(ownerIds: number[]): SyncTarget[] {
  const targets: SyncTarget[] = [];
  const languages = ["", "en", "bn", "ar"];
  const scopes: { label: string; scope: unknown; key: string; kind: CommandScope }[] = [
    { label: "default", scope: { type: "default" }, key: "default", kind: "private" },
    { label: "private", scope: { type: "all_private_chats" }, key: "all_private_chats", kind: "private" },
    { label: "groups", scope: { type: "all_group_chats" }, key: "all_group_chats", kind: "group" },
    {
      label: "group admins",
      scope: { type: "all_chat_administrators" },
      key: "all_chat_administrators",
      kind: "groupAdmin",
    },
  ];
  for (const entry of scopes) {
    for (const language of languages) {
      targets.push({ label: entry.label, scope: entry.scope, scopeKey: entry.key, language });
    }
  }
  for (const ownerId of ownerIds) {
    for (const language of languages) {
      targets.push({
        label: `owner ${ownerId}`,
        scope: { type: "chat", chat_id: ownerId },
        scopeKey: `chat:${ownerId}`,
        language,
      });
    }
  }
  return targets;
}

/** Which registry scope a sync target draws from. */
export function scopeKindFor(scopeKey: string): CommandScope {
  if (scopeKey === "all_group_chats") return "group";
  if (scopeKey === "all_chat_administrators") return "groupAdmin";
  if (scopeKey.startsWith("chat:")) return "owner";
  return "private";
}

export function languageFor(code: string): CommandLanguage {
  return code === "bn" || code === "ar" ? code : "en";
}

export interface SyncResult {
  target: SyncTarget;
  ok: boolean;
  count: number;
  error: string | null;
}

/** A cheap fingerprint of what the menu should be, so an unchanged menu is not re-pushed. */
export function planHash(ownerIds: number[]): string {
  const parts: string[] = [];
  for (const target of syncTargets(ownerIds)) {
    const kind = scopeKindFor(target.scopeKey);
    const list = toTelegramCommands(kind, languageFor(target.language));
    parts.push(`${target.scopeKey}|${target.language}|${list.map((x) => `${x.command}=${x.description}`).join(",")}`);
  }
  let hash = 5381;
  const text = parts.join("\n");
  for (let i = 0; i < text.length; i++) hash = ((hash << 5) + hash + text.charCodeAt(i)) >>> 0;
  return hash.toString(36);
}

/**
 * Pushes every target. One failing scope is reported and the rest still apply, because a
 * half-synced menu is better than none and the failure is visible in /sync and /admin.
 */
export async function applyCommandSync(api: CommandsApi, ownerIds: number[]): Promise<SyncResult[]> {
  const results: SyncResult[] = [];
  for (const target of syncTargets(ownerIds)) {
    const kind = scopeKindFor(target.scopeKey);
    const commands = toTelegramCommands(kind, languageFor(target.language));
    const other: { scope?: unknown; language_code?: string } = { scope: target.scope };
    if (target.language) other.language_code = target.language;
    try {
      await api.setMyCommands(commands, other);
      results.push({ target, ok: true, count: commands.length, error: null });
    } catch (error) {
      results.push({
        target,
        ok: false,
        count: commands.length,
        error: String(error instanceof Error ? error.message : error).slice(0, 120),
      });
    }
  }
  return results;
}

/** Reads back what Telegram actually holds, for verification rather than assumption. */
export async function readBackCommands(
  api: CommandsApi,
  ownerIds: number[],
): Promise<{ target: SyncTarget; commands: TelegramCommand[]; error: string | null }[]> {
  const out: { target: SyncTarget; commands: TelegramCommand[]; error: string | null }[] = [];
  for (const target of syncTargets(ownerIds)) {
    const other: { scope?: unknown; language_code?: string } = { scope: target.scope };
    if (target.language) other.language_code = target.language;
    try {
      out.push({ target, commands: await api.getMyCommands(other), error: null });
    } catch (error) {
      out.push({
        target,
        commands: [],
        error: String(error instanceof Error ? error.message : error).slice(0, 120),
      });
    }
  }
  return out;
}

/** Legacy commands that must never reappear in the menu. */
export const RETIRED_COMMANDS = [
  "settings_old",
  "groupstats_old",
  "config_old",
  "panel_old",
];

/** True when a command in Telegram's list is not in the registry, i.e. it is stale. */
export function staleCommands(registered: TelegramCommand[], scope: CommandScope): string[] {
  const known = new Set(commandsFor(scope).map((spec) => spec.name));
  return registered.map((entry) => entry.command).filter((name) => !known.has(name));
}
