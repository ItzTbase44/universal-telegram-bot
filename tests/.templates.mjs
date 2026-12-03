// src/lib/dna.ts
var DNA_FIELDS = [
  "antispam_enabled",
  "antispam_mode",
  "filter_mode",
  "link_policy",
  "moderation_mode",
  "warn_action",
  "warn_limit",
  "warn_expiry_days",
  "welcome_enabled",
  "welcome_text",
  "goodbye_enabled",
  "goodbye_text",
  "rules_text",
  "language",
  "description",
  "dry_run"
];
function compareDna(from, to) {
  const differences = [];
  for (const field of DNA_FIELDS) {
    const a = from[field];
    const b = to[field];
    if (JSON.stringify(a ?? null) !== JSON.stringify(b ?? null)) {
      differences.push({ field, from: a ?? null, to: b ?? null });
    }
  }
  return differences;
}

// src/lib/templates.ts
var GROUP_SAFE = {
  antispam_mode: "dry",
  filter_mode: "dry",
  enforcement_enabled: false,
  dry_run: true
};
var TEMPLATES = [
  {
    key: "public_chat",
    target: "group",
    name: { en: "Public Chat Group", bn: "\u09AA\u09BE\u09AC\u09B2\u09BF\u0995 \u099A\u09CD\u09AF\u09BE\u099F \u0997\u09CD\u09B0\u09C1\u09AA", ar: "\u0645\u062C\u0645\u0648\u0639\u0629 \u0639\u0627\u0645\u0629" },
    summary: {
      en: "Open community, welcome on, link limit, warnings on",
      bn: "\u0996\u09CB\u09B2\u09BE \u0995\u09AE\u09BF\u0989\u09A8\u09BF\u099F\u09BF, \u09B8\u09CD\u09AC\u09BE\u0997\u09A4\u09AE \u099A\u09BE\u09B2\u09C1, \u09B2\u09BF\u0982\u0995 \u09B8\u09C0\u09AE\u09BE, \u09B8\u09A4\u09B0\u09CD\u0995\u09A4\u09BE \u099A\u09BE\u09B2\u09C1",
      ar: "\u0645\u062C\u062A\u0645\u0639 \u0645\u0641\u062A\u0648\u062D\u060C \u062A\u0631\u062D\u064A\u0628 \u0645\u0641\u0639\u0651\u0644\u060C \u062D\u062F \u0644\u0644\u0631\u0648\u0627\u0628\u0637\u060C \u062A\u062D\u0630\u064A\u0631\u0627\u062A"
    },
    dna: {
      ...GROUP_SAFE,
      welcome_enabled: true,
      goodbye_enabled: false,
      warn_limit: 3,
      link_policy: "limit"
    }
  },
  {
    key: "private_community",
    target: "group",
    name: { en: "Private Community", bn: "\u09AA\u09CD\u09B0\u09BE\u0987\u09AD\u09C7\u099F \u0995\u09AE\u09BF\u0989\u09A8\u09BF\u099F\u09BF", ar: "\u0645\u062C\u062A\u0645\u0639 \u062E\u0627\u0635" },
    summary: {
      en: "Closed circle, strict links, longer grace, warnings on",
      bn: "\u09AC\u09A8\u09CD\u09A7 c\xEDrculo, \u0995\u09A0\u09CB\u09B0 \u09B2\u09BF\u0982\u0995, \u09A6\u09C0\u09B0\u09CD\u0998 \u0997\u09CD\u09B0\u09C7\u09B8, \u09B8\u09A4\u09B0\u09CD\u0995\u09A4\u09BE",
      ar: "\u062F\u0627\u0626\u0631\u0629 \u0645\u063A\u0644\u0642\u0629\u060C \u0631\u0648\u0627\u0628\u0637 \u0635\u0627\u0631\u0645\u0629\u060C \u0645\u0647\u0644\u0629 \u0623\u0637\u0648\u0644\u060C \u062A\u062D\u0630\u064A\u0631\u0627\u062A"
    },
    dna: {
      ...GROUP_SAFE,
      welcome_enabled: true,
      goodbye_enabled: true,
      warn_limit: 2,
      link_policy: "block"
    }
  },
  {
    key: "business",
    target: "group",
    name: { en: "Business Group", bn: "\u09AC\u09BF\u099C\u09A8\u09C7\u09B8 \u0997\u09CD\u09B0\u09C1\u09AA", ar: "\u0645\u062C\u0645\u0648\u0639\u0629 \u0623\u0639\u0645\u0627\u0644" },
    summary: {
      en: "Professional tone, links allowed, light warnings",
      bn: "\u09AA\u09C7\u09B6\u09BE\u09A6\u09BE\u09B0 \u09AA\u09B0\u09BF\u09AC\u09C7\u09B6, \u09B2\u09BF\u0982\u0995 \u0985\u09A8\u09C1\u09AE\u09CB\u09A6\u09BF\u09A4, \u09B9\u09BE\u09B2\u0995\u09BE \u09B8\u09A4\u09B0\u09CD\u0995\u09A4\u09BE",
      ar: "\u0637\u0627\u0628\u0639 \u0645\u0647\u0646\u064A\u060C \u0631\u0648\u0627\u0628\u0637 \u0645\u0633\u0645\u0648\u062D\u0629\u060C \u062A\u062D\u0630\u064A\u0631\u0627\u062A \u062E\u0641\u064A\u0641\u0629"
    },
    dna: {
      ...GROUP_SAFE,
      welcome_enabled: true,
      goodbye_enabled: false,
      warn_limit: 4,
      link_policy: "allow"
    }
  },
  {
    key: "education",
    target: "group",
    name: { en: "Education Group", bn: "\u09B6\u09BF\u0995\u09CD\u09B7\u09BE \u0997\u09CD\u09B0\u09C1\u09AA", ar: "\u0645\u062C\u0645\u0648\u0639\u0629 \u062A\u0639\u0644\u064A\u0645\u064A\u0629" },
    summary: {
      en: "Study group, rules-first welcome, links allowed for resources",
      bn: "\u09B8\u09CD\u099F\u09BE\u09A1\u09BF \u0997\u09CD\u09B0\u09C1\u09AA, \u09A8\u09BF\u09AF\u09BC\u09AE-\u09AA\u09CD\u09B0\u09A5\u09AE \u09B8\u09CD\u09AC\u09BE\u0997\u09A4\u09AE, \u09B0\u09BF\u09B8\u09CB\u09B0\u09CD\u09B8 \u09B2\u09BF\u0982\u0995 \u0985\u09A8\u09C1\u09AE\u09CB\u09A6\u09BF\u09A4",
      ar: "\u0645\u062C\u0645\u0648\u0639\u0629 \u062F\u0631\u0627\u0633\u064A\u0629\u060C \u062A\u0631\u062D\u064A\u0628 \u0628\u0627\u0644\u0642\u0648\u0627\u0639\u062F\u060C \u0631\u0648\u0627\u0628\u0637 \u0627\u0644\u0645\u0635\u0627\u062F\u0631 \u0645\u0633\u0645\u0648\u062D\u0629"
    },
    dna: {
      ...GROUP_SAFE,
      welcome_enabled: true,
      goodbye_enabled: false,
      warn_limit: 3,
      link_policy: "limit"
    }
  },
  {
    key: "gaming",
    target: "group",
    name: { en: "Gaming Community", bn: "\u0997\u09C7\u09AE\u09BF\u0982 \u0995\u09AE\u09BF\u0989\u09A8\u09BF\u099F\u09BF", ar: "\u0645\u062C\u062A\u0645\u0639 \u0627\u0644\u0623\u0644\u0639\u0627\u0628" },
    summary: {
      en: "Lively chat, links allowed, duplicates watched",
      bn: "\u09AA\u09CD\u09B0\u09BE\u09A3\u09AC\u09A8\u09CD\u09A4 \u099A\u09CD\u09AF\u09BE\u099F, \u09B2\u09BF\u0982\u0995 \u0985\u09A8\u09C1\u09AE\u09CB\u09A6\u09BF\u09A4, \u09A1\u09C1\u09AA\u09CD\u09B2\u09BF\u0995\u09C7\u099F \u09A8\u099C\u09B0\u09A6\u09BE\u09B0\u09BF",
      ar: "\u062F\u0631\u062F\u0634\u0629 \u0646\u0634\u0637\u0629\u060C \u0631\u0648\u0627\u0628\u0637 \u0645\u0633\u0645\u0648\u062D\u0629\u060C \u0645\u0631\u0627\u0642\u0628\u0629 \u0627\u0644\u062A\u0643\u0631\u0627\u0631"
    },
    dna: {
      ...GROUP_SAFE,
      welcome_enabled: true,
      goodbye_enabled: true,
      warn_limit: 3,
      link_policy: "allow"
    }
  },
  {
    key: "custom",
    target: "group",
    name: { en: "Custom Configuration", bn: "\u0995\u09BE\u09B8\u09CD\u099F\u09AE \u0995\u09A8\u09AB\u09BF\u0997\u09BE\u09B0\u09C7\u09B6\u09A8", ar: "\u0625\u0639\u062F\u0627\u062F\u0627\u062A \u0645\u062E\u0635\u0635\u0629" },
    summary: {
      en: "Nothing is changed. Configure the community yourself",
      bn: "\u0995\u09BF\u099B\u09C1\u0987 \u09AA\u09B0\u09BF\u09AC\u09B0\u09CD\u09A4\u09A8 \u09B9\u09AC\u09C7 \u09A8\u09BE\u0964 \u09A8\u09BF\u099C\u09C7 \u0995\u09A8\u09AB\u09BF\u0997\u09BE\u09B0 \u0995\u09B0\u09C1\u09A8",
      ar: "\u0644\u0627 \u062A\u063A\u064A\u064A\u0631. \u0627\u0636\u0628\u0637 \u0627\u0644\u0645\u062C\u062A\u0645\u0639 \u0628\u0646\u0641\u0633\u0643"
    },
    dna: {}
  },
  {
    key: "news_channel",
    target: "channel",
    name: { en: "News Channel", bn: "\u09A8\u09BF\u0989\u099C \u099A\u09CD\u09AF\u09BE\u09A8\u09C7\u09B2", ar: "\u0642\u0646\u0627\u0629 \u0623\u062E\u0628\u0627\u0631" },
    summary: {
      en: "Post monitoring off, notifications on",
      bn: "\u09AA\u09CB\u09B8\u09CD\u099F \u09AE\u09A8\u09BF\u099F\u09B0\u09BF\u0982 \u09AC\u09A8\u09CD\u09A7, \u09A8\u09CB\u099F\u09BF\u09AB\u09BF\u0995\u09C7\u09B6\u09A8 \u099A\u09BE\u09B2\u09C1",
      ar: "\u0645\u0631\u0627\u0642\u0628\u0629 \u0627\u0644\u0645\u0646\u0634\u0648\u0631\u0627\u062A \u0645\u062A\u0648\u0642\u0641\u0629\u060C \u0627\u0644\u0625\u0634\u0639\u0627\u0631\u0627\u062A \u0645\u0641\u0639\u0651\u0644\u0629"
    },
    channel: { feature_enabled: true, post_monitoring: false, notifications_enabled: true }
  },
  {
    key: "video_channel",
    target: "channel",
    name: { en: "Video Channel", bn: "\u09AD\u09BF\u09A1\u09BF\u0993 \u099A\u09CD\u09AF\u09BE\u09A8\u09C7\u09B2", ar: "\u0642\u0646\u0627\u0629 \u0641\u064A\u062F\u064A\u0648" },
    summary: {
      en: "Post monitoring on, notifications on",
      bn: "\u09AA\u09CB\u09B8\u09CD\u099F \u09AE\u09A8\u09BF\u099F\u09B0\u09BF\u0982 \u099A\u09BE\u09B2\u09C1, \u09A8\u09CB\u099F\u09BF\u09AB\u09BF\u0995\u09C7\u09B6\u09A8 \u099A\u09BE\u09B2\u09C1",
      ar: "\u0645\u0631\u0627\u0642\u0628\u0629 \u0627\u0644\u0645\u0646\u0634\u0648\u0631\u0627\u062A \u0645\u0641\u0639\u0651\u0644\u0629\u060C \u0627\u0644\u0625\u0634\u0639\u0627\u0631\u0627\u062A \u0645\u0641\u0639\u0651\u0644\u0629"
    },
    channel: { feature_enabled: true, post_monitoring: true, notifications_enabled: true }
  }
];
function templateByKey(key) {
  return TEMPLATES.find((template) => template.key === key) ?? null;
}
function templatesFor(target) {
  return TEMPLATES.filter((template) => template.target === target);
}
function templateName(template, language) {
  return template.name[language] ?? template.name.en;
}
function templateSummary(template, language) {
  return template.summary[language] ?? template.summary.en;
}
function previewGroupTemplate(template, current) {
  if (!template.dna) return [];
  const proposed = { ...current, ...template.dna };
  return compareDna(current, proposed);
}
function previewChannelTemplate(template, current) {
  const out = [];
  for (const [field, value] of Object.entries(template.channel ?? {})) {
    const snake = field;
    if (current[snake] !== value) out.push({ field: snake, from: current[snake], to: value });
  }
  return out;
}
function templatePatch(template, allowedColumns) {
  const patch = {};
  for (const [field, value] of Object.entries(template.dna ?? {})) {
    const column = allowedColumns[field];
    if (column) patch[column] = value;
  }
  return patch;
}
export {
  TEMPLATES,
  previewChannelTemplate,
  previewGroupTemplate,
  templateByKey,
  templateName,
  templatePatch,
  templateSummary,
  templatesFor
};
