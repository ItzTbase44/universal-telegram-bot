// Guided community templates.
//
// A template is a named bundle of settings that the build can actually apply today. It never
// enables a module that is not finished: enforcement stays off and anti-spam stays in dry run,
// because a template that silently starts punishing members is worse than no template.

import type { Dna } from "./dna";
import { compareDna, type Difference } from "./dna";

export type TemplateTarget = "group" | "channel";

export interface TemplateSpec {
  key: string;
  target: TemplateTarget;
  name: Record<"en" | "bn" | "ar", string>;
  summary: Record<"en" | "bn" | "ar", string>;
  /** Group settings in DNA space. Empty for channel templates. */
  dna?: Partial<Dna>;
  /** Channel columns. Empty for group templates. */
  channel?: Record<string, unknown>;
}

const GROUP_SAFE = {
  antispam_mode: "dry" as const,
  filter_mode: "dry" as const,
  enforcement_enabled: false,
  dry_run: true,
};

export const TEMPLATES: TemplateSpec[] = [
  {
    key: "public_chat",
    target: "group",
    name: { en: "Public Chat Group", bn: "পাবলিক চ্যাট গ্রুপ", ar: "مجموعة عامة" },
    summary: {
      en: "Open community, welcome on, link limit, warnings on",
      bn: "খোলা কমিউনিটি, স্বাগতম চালু, লিংক সীমা, সতর্কতা চালু",
      ar: "مجتمع مفتوح، ترحيب مفعّل، حد للروابط، تحذيرات",
    },
    dna: {
      ...GROUP_SAFE,
      welcome_enabled: true,
      goodbye_enabled: false,
      warn_limit: 3,
      link_policy: "limit",
    },
  },
  {
    key: "private_community",
    target: "group",
    name: { en: "Private Community", bn: "প্রাইভেট কমিউনিটি", ar: "مجتمع خاص" },
    summary: {
      en: "Closed circle, strict links, longer grace, warnings on",
      bn: "বন্ধ círculo, কঠোর লিংক, দীর্ঘ গ্রেস, সতর্কতা",
      ar: "دائرة مغلقة، روابط صارمة، مهلة أطول، تحذيرات",
    },
    dna: {
      ...GROUP_SAFE,
      welcome_enabled: true,
      goodbye_enabled: true,
      warn_limit: 2,
      link_policy: "block",
    },
  },
  {
    key: "business",
    target: "group",
    name: { en: "Business Group", bn: "বিজনেস গ্রুপ", ar: "مجموعة أعمال" },
    summary: {
      en: "Professional tone, links allowed, light warnings",
      bn: "পেশাদার পরিবেশ, লিংক অনুমোদিত, হালকা সতর্কতা",
      ar: "طابع مهني، روابط مسموحة، تحذيرات خفيفة",
    },
    dna: {
      ...GROUP_SAFE,
      welcome_enabled: true,
      goodbye_enabled: false,
      warn_limit: 4,
      link_policy: "allow",
    },
  },
  {
    key: "education",
    target: "group",
    name: { en: "Education Group", bn: "শিক্ষা গ্রুপ", ar: "مجموعة تعليمية" },
    summary: {
      en: "Study group, rules-first welcome, links allowed for resources",
      bn: "স্টাডি গ্রুপ, নিয়ম-প্রথম স্বাগতম, রিসোর্স লিংক অনুমোদিত",
      ar: "مجموعة دراسية، ترحيب بالقواعد، روابط المصادر مسموحة",
    },
    dna: {
      ...GROUP_SAFE,
      welcome_enabled: true,
      goodbye_enabled: false,
      warn_limit: 3,
      link_policy: "limit",
    },
  },
  {
    key: "gaming",
    target: "group",
    name: { en: "Gaming Community", bn: "গেমিং কমিউনিটি", ar: "مجتمع الألعاب" },
    summary: {
      en: "Lively chat, links allowed, duplicates watched",
      bn: "প্রাণবন্ত চ্যাট, লিংক অনুমোদিত, ডুপ্লিকেট নজরদারি",
      ar: "دردشة نشطة، روابط مسموحة، مراقبة التكرار",
    },
    dna: {
      ...GROUP_SAFE,
      welcome_enabled: true,
      goodbye_enabled: true,
      warn_limit: 3,
      link_policy: "allow",
    },
  },
  {
    key: "custom",
    target: "group",
    name: { en: "Custom Configuration", bn: "কাস্টম কনফিগারেশন", ar: "إعدادات مخصصة" },
    summary: {
      en: "Nothing is changed. Configure the community yourself",
      bn: "কিছুই পরিবর্তন হবে না। নিজে কনফিগার করুন",
      ar: "لا تغيير. اضبط المجتمع بنفسك",
    },
    dna: {},
  },
  {
    key: "news_channel",
    target: "channel",
    name: { en: "News Channel", bn: "নিউজ চ্যানেল", ar: "قناة أخبار" },
    summary: {
      en: "Post monitoring off, notifications on",
      bn: "পোস্ট মনিটরিং বন্ধ, নোটিফিকেশন চালু",
      ar: "مراقبة المنشورات متوقفة، الإشعارات مفعّلة",
    },
    channel: { feature_enabled: true, post_monitoring: false, notifications_enabled: true },
  },
  {
    key: "video_channel",
    target: "channel",
    name: { en: "Video Channel", bn: "ভিডিও চ্যানেল", ar: "قناة فيديو" },
    summary: {
      en: "Post monitoring on, notifications on",
      bn: "পোস্ট মনিটরিং চালু, নোটিফিকেশন চালু",
      ar: "مراقبة المنشورات مفعّلة، الإشعارات مفعّلة",
    },
    channel: { feature_enabled: true, post_monitoring: true, notifications_enabled: true },
  },
];

export function templateByKey(key: string): TemplateSpec | null {
  return TEMPLATES.find((template) => template.key === key) ?? null;
}

export function templatesFor(target: TemplateTarget): TemplateSpec[] {
  return TEMPLATES.filter((template) => template.target === target);
}

export function templateName(template: TemplateSpec, language: "en" | "bn" | "ar"): string {
  return template.name[language] ?? template.name.en;
}

export function templateSummary(template: TemplateSpec, language: "en" | "bn" | "ar"): string {
  return template.summary[language] ?? template.summary.en;
}

/** Group templates preview as a real difference against the current settings. */
export function previewGroupTemplate(
  template: TemplateSpec,
  current: Dna,
): Difference[] {
  if (!template.dna) return [];
  const proposed: Dna = { ...current, ...template.dna };
  return compareDna(current, proposed);
}

/** Channel templates are compared column by column; there are only a few of them. */
export function previewChannelTemplate(
  template: TemplateSpec,
  current: Record<string, unknown>,
): { field: string; from: unknown; to: unknown }[] {
  const out: { field: string; from: unknown; to: unknown }[] = [];
  for (const [field, value] of Object.entries(template.channel ?? {})) {
    const snake = field;
    if (current[snake] !== value) out.push({ field: snake, from: current[snake], to: value });
  }
  return out;
}

/** Only whitelisted columns ever reach the database, whatever a template contains. */
export function templatePatch(
  template: TemplateSpec,
  allowedColumns: Record<string, string>,
): Record<string, unknown> {
  const patch: Record<string, unknown> = {};
  for (const [field, value] of Object.entries(template.dna ?? {})) {
    const column = allowedColumns[field];
    if (column) patch[column] = value;
  }
  return patch;
}
