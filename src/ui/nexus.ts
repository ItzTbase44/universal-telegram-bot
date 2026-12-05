// The NEXUS interface: every screen the main menu can reach, plus the router that
// maps a callback to a screen. Screens are returned, never sent, so navigation edits
// one message instead of flooding the chat.
//
// Honesty rule for this file: a screen may only show numbers that were actually read,
// and a module that is not built yet says so in plain words. No fake toggles, no fake
// counters, no "coming soon" button that pretends to work.

import type { AiMode, Language, Plan, UserProfile } from "../lib/users";
import { AI_MODES, PLANS } from "../lib/users";
import type { BuildInfo } from "../version";

export interface Button {
  text: string;
  callback_data: string;
}

export interface Screen {
  text: string;
  keyboard?: { inline_keyboard: Button[][] };
}

export interface NexusCounts {
  groups: number;
  channels: number;
  routes: number;
  warnings: number;
  moderationEvents: number;
  filterEvents: number;
  registeredUsers: number;
  usersExact: boolean;
}

export interface NexusView {
  user: UserProfile;
  isOwner: boolean;
  botUsername: string;
  build: BuildInfo;
  counts: NexusCounts;
  ownerCount: number;
  now?: number;
}

export interface HealthInput {
  view: NexusView;
  botIdentity: { ok: true; username: string; id: number } | { ok: false; reason: string };
  uptimeSeconds: number;
  missingConfig: string[];
}

const esc = (value: string): string =>
  value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

const MODE_LABEL: Record<AiMode, string> = {
  assistant: "Assistant",
  copilot: "Co-Pilot",
  autopilot: "Auto-Pilot",
  shadow: "Shadow",
};

const MODE_NOTE: Record<AiMode, string> = {
  assistant: "Answers questions and recommends actions. Executes nothing.",
  copilot: "Prepares action proposals and waits for an administrator to approve.",
  autopilot: "Runs only pre-authorized, bounded, low-risk actions.",
  shadow: "Records what it would have done. Executes nothing.",
};

const PLAN_LIMIT: Record<Plan, string> = {
  FREE: "1 community · basic protection",
  PRO: "5 communities · automation · AI",
  BUSINESS: "25 communities · forwarding · analytics",
  ENTERPRISE: "custom limits",
  LIFETIME_PREMIUM: "permanent · unlimited internal entitlements",
};

interface Strings {
  title: string;
  welcome: string;
  account: string;
  communities: string;
  aiMode: string;
  plan: string;
  select: string;
  close: string;
  back: string;
  home: string;
  ownerConsole: string;
  live: string;
  readOnly: string;
  planned: string;
  phase: string;
  saved: string;
  closed: string;
  expired: string;
  notOwner: string;
  thisChat: string;
  privateOnly: string;
}

const STRINGS: Record<Language, Strings> = {
  en: {
    title: "IT'z GCM — NEXUS",
    welcome: "Welcome to your Intelligent Community Management System.",
    account: "Account",
    communities: "Communities",
    aiMode: "AI Mode",
    plan: "Plan",
    select: "Select your preferred module:",
    close: "Close",
    back: "Back",
    home: "Home",
    ownerConsole: "Global Owner Console",
    live: "Live",
    readOnly: "Read-only preview",
    planned: "Not built yet",
    phase: "phase",
    saved: "Saved.",
    closed: "Menu closed. Send /menu to reopen it.",
    expired: "This menu is out of date. Send /menu to open a fresh one.",
    notOwner: "This area is restricted to the bot owner.",
    thisChat: "this chat",
    privateOnly: "Open this in a private chat with the bot.",
  },
  bn: {
    title: "IT'z GCM — NEXUS",
    welcome: "আপনার বুদ্ধিমান কমিউনিটি ম্যানেজমেন্ট সিস্টেমে স্বাগতম।",
    account: "অ্যাকাউন্ট",
    communities: "কমিউনিটি",
    aiMode: "এআই মোড",
    plan: "প্ল্যান",
    select: "আপনার পছন্দের মডিউল বেছে নিন:",
    close: "বন্ধ করুন",
    back: "পেছনে",
    home: "হোম",
    ownerConsole: "গ্লোবাল ওনার কনসোল",
    live: "সক্রিয়",
    readOnly: "শুধু পড়ার পূর্বরূপ",
    planned: "এখনো তৈরি হয়নি",
    phase: "পর্যায়",
    saved: "সংরক্ষিত।",
    closed: "মেনু বন্ধ হয়েছে। আবার খুলতে /menu পাঠান।",
    expired: "এই মেনু পুরোনো। নতুন মেনু খুলতে /menu পাঠান।",
    notOwner: "এই অংশ শুধু বট মালিকের জন্য।",
    thisChat: "এই চ্যাট",
    privateOnly: "এটি বটের সাথে প্রাইভেট চ্যাটে খুলুন।",
  },
  ar: {
    title: "IT'z GCM — NEXUS",
    welcome: "مرحبًا بك في نظام إدارة المجتمعات الذكي.",
    account: "الحساب",
    communities: "المجتمعات",
    aiMode: "وضع الذكاء",
    plan: "الخطة",
    select: "اختر الوحدة التي تريدها:",
    close: "إغلاق",
    back: "رجوع",
    home: "الرئيسية",
    ownerConsole: "لوحة المالك العامة",
    live: "مفعّل",
    readOnly: "عرض للقراءة فقط",
    planned: "لم يُبنَ بعد",
    phase: "المرحلة",
    saved: "تم الحفظ.",
    closed: "تم إغلاق القائمة. أرسل /menu لفتحها من جديد.",
    expired: "هذه القائمة قديمة. أرسل /menu لفتح قائمة جديدة.",
    notOwner: "هذا القسم مخصص لمالك البوت فقط.",
    thisChat: "هذه المحادثة",
    privateOnly: "افتح هذا في محادثة خاصة مع البوت.",
  },
};

export function strings(language: Language): Strings {
  return STRINGS[language] ?? STRINGS.en;
}

const back = (view: NexusView, target = "nx:home"): Button[] => [
  { text: `◀️ ${strings(view.user.language).back}`, callback_data: target },
  { text: `🏠 ${strings(view.user.language).home}`, callback_data: "nx:home" },
];

const closeButton = (view: NexusView): Button[] => [
  { text: `✖️ ${strings(view.user.language).close}`, callback_data: "nx:close" },
];

function statusLine(view: NexusView, status: "live" | "readOnly" | "planned", phase: number): string {
  const s = strings(view.user.language);
  const label =
    status === "live" ? `🟢 ${s.live}` : status === "readOnly" ? `🟡 ${s.readOnly}` : `⚪️ ${s.planned}`;
  return `${label} · ${s.phase} ${phase}`;
}

function accountName(user: UserProfile): string {
  if (user.username) return `@${esc(user.username)}`;
  if (user.firstName) return esc(user.firstName);
  return String(user.userId);
}

export function mainScreen(view: NexusView): Screen {
  const s = strings(view.user.language);
  const rows: Button[][] = [
    [
      { text: "🧠 NEXUS AI", callback_data: "nx:m:ai" },
      { text: "🌐 My Communities", callback_data: "nx:m:com" },
    ],
    [
      { text: "🛡 Protection", callback_data: "nx:m:prot" },
      { text: "⚡ Automation", callback_data: "nx:m:auto" },
    ],
    [
      { text: "🔄 Auto Forward", callback_data: "nx:m:fwd" },
      { text: "✅ Auto Approval", callback_data: "nx:m:appr" },
    ],
    [
      { text: "🎨 Content Studio", callback_data: "nx:m:studio" },
      { text: "🔐 File Vault", callback_data: "nx:m:vault" },
    ],
    [
      { text: "📊 Intelligence", callback_data: "nx:m:ins" },
      { text: "🧩 Smart Tools", callback_data: "nx:m:tools" },
    ],
    [
      { text: "👤 My Account", callback_data: "nx:m:acct" },
      { text: "⚙️ Settings", callback_data: "nx:m:set" },
    ],
    [
      { text: "💎 Premium", callback_data: "nx:m:prem" },
      { text: "🎧 Support", callback_data: "nx:m:support" },
    ],
  ];
  if (view.isOwner) rows.push([{ text: "👑 Global Owner Console", callback_data: "nx:m:owner" }]);
  rows.push(closeButton(view));

  return {
    text: [
      `🛡️ <b>${s.title}</b>`,
      "",
      s.welcome,
      "",
      `${s.account}: <b>${accountName(view.user)}</b>`,
      `${s.communities}: <b>${view.counts.groups}</b>`,
      `${s.aiMode}: <b>${MODE_LABEL[view.user.aiMode]}</b>`,
      `${s.plan}: <b>${view.user.plan}</b>`,
      "",
      s.select,
    ].join("\n"),
    keyboard: { inline_keyboard: rows },
  };
}

export function aiScreen(view: NexusView): Screen {
  const modeRows: Button[][] = AI_MODES.map((mode) => [
    {
      text: `${view.user.aiMode === mode ? "✅" : "▫️"} ${MODE_LABEL[mode]}`,
      callback_data: `nx:am:${mode}`,
    },
  ]);
  return {
    text: [
      "🧠 <b>NEXUS AI</b>",
      statusLine(view, "planned", 4),
      "",
      `Selected mode: <b>${MODE_LABEL[view.user.aiMode]}</b>`,
      `<i>${MODE_NOTE[view.user.aiMode]}</i>`,
      "",
      "Your mode choice is stored now. The AI engine, provider connection and the",
      "typed action executor arrive in Phase 4, so nothing here answers or acts yet.",
    ].join("\n"),
    keyboard: { inline_keyboard: [...modeRows, back(view)] },
  };
}

export function communitiesScreen(view: NexusView): Screen {
  return {
    text: [
      "🌐 <b>MY COMMUNITIES</b>",
      statusLine(view, "readOnly", 2),
      "",
      `Groups registered: <b>${view.counts.groups}</b>`,
      `Channels registered: <b>${view.counts.channels}</b>`,
      "",
      "Registration is live: add the bot to a group as administrator, then send",
      "/register there. Channels use /addchannel. Full community management,",
      "templates and the Permission Doctor land in Phase 2.",
    ].join("\n"),
    keyboard: { inline_keyboard: [back(view)] },
  };
}

export function protectionScreen(view: NexusView): Screen {
  return {
    text: [
      "🛡 <b>PROTECTION</b>",
      statusLine(view, "readOnly", 3),
      "",
      `Groups under configuration: <b>${view.counts.groups}</b>`,
      `Active warnings: <b>${view.counts.warnings}</b>`,
      `Filter detections recorded: <b>${view.counts.filterEvents}</b>`,
      `Moderation events recorded: <b>${view.counts.moderationEvents}</b>`,
      "",
      "Anti-spam, filters, warnings and moderation commands are already wired to these",
      "counters. Raid detection, captcha and the security profiles arrive in Phase 3.",
      "",
      "<i>Counters are bounded reads, so they are lower bounds, not totals.</i>",
    ].join("\n"),
    keyboard: { inline_keyboard: [back(view)] },
  };
}

export function automationScreen(view: NexusView): Screen {
  return {
    text: [
      "⚡ <b>AUTOMATION</b>",
      statusLine(view, "planned", 5),
      "",
      "No workflow engine is deployed in this build, so there is nothing to list and",
      "nothing is executing. WHEN → IF → THEN flows, dry run, shadow mode and the",
      "execution log arrive in Phase 5.",
    ].join("\n"),
    keyboard: { inline_keyboard: [back(view)] },
  };
}

export function forwardScreen(view: NexusView): Screen {
  return {
    text: [
      "🔄 <b>AUTO FORWARD</b>",
      statusLine(view, "live", 3),
      "",
      `Forward routes configured: <b>${view.counts.routes}</b>`,
      "",
      "Routes are managed by the owner with /forward, /addroute, /routes and /routeinfo.",
      "Delivery is recorded as sent, failed or uncertain, and an uncertain delivery is",
      "never retried and never reported as failed.",
    ].join("\n"),
    keyboard: { inline_keyboard: [back(view)] },
  };
}

export function approvalScreen(view: NexusView): Screen {
  return {
    text: [
      "✅ <b>AUTO APPROVAL</b>",
      statusLine(view, "planned", 3),
      "",
      "Join request handling is not deployed yet. When it is, every request the bot",
      "receives will be stored and shown here with its decision and history.",
      "",
      "<i>Telegram does not expose a complete historical list of join requests, so this",
      "screen will only ever show what the bot actually received.</i>",
    ].join("\n"),
    keyboard: { inline_keyboard: [back(view)] },
  };
}

export function studioScreen(view: NexusView): Screen {
  return {
    text: [
      "🎨 <b>CONTENT STUDIO</b>",
      statusLine(view, "planned", 6),
      "",
      "Post drafting, media albums, templates and scheduled publishing arrive in Phase 6.",
      "No post can be published from this build.",
    ].join("\n"),
    keyboard: { inline_keyboard: [back(view)] },
  };
}

export function vaultScreen(view: NexusView): Screen {
  return {
    text: [
      "🔐 <b>FILE VAULT</b>",
      statusLine(view, "planned", 6),
      "",
      "Private file storage, expiring share links and access history arrive in Phase 6.",
      "Nothing is stored for you yet.",
    ].join("\n"),
    keyboard: { inline_keyboard: [back(view)] },
  };
}

export function insightScreen(view: NexusView): Screen {
  const users = view.counts.usersExact
    ? `${view.counts.registeredUsers}`
    : `≥ ${view.counts.registeredUsers}`;
  return {
    text: [
      "📊 <b>INTELLIGENCE</b>",
      statusLine(view, "readOnly", 6),
      "",
      `Registered users: <b>${users}</b>`,
      `Communities: <b>${view.counts.groups}</b>`,
      `Moderation events: <b>${view.counts.moderationEvents}</b>`,
      `Active warnings: <b>${view.counts.warnings}</b>`,
      `Filter detections: <b>${view.counts.filterEvents}</b>`,
      "",
      "These are observations from this bot's own records. They are not totals for a",
      "community, and the Bot API does not expose full member lists or all messages.",
      "Reports, CSV export and the Health Score arrive in Phase 6.",
    ].join("\n"),
    keyboard: { inline_keyboard: [back(view)] },
  };
}

export function toolsScreen(view: NexusView): Screen {
  return {
    text: [
      "🧩 <b>SMART TOOLS</b>",
      statusLine(view, "planned", 5),
      "",
      "Permission Doctor, Community DNA, Time Machine, Smart Clone, Shadow Mode and the",
      "AI Conflict Detector arrive with Phases 2 to 5. None of them is active yet.",
    ].join("\n"),
    keyboard: { inline_keyboard: [back(view)] },
  };
}

export function accountScreen(view: NexusView): Screen {
  const user = view.user;
  return {
    text: [
      "👤 <b>MY ACCOUNT</b>",
      "",
      `Telegram ID: <code>${user.userId}</code>`,
      `Name: <b>${accountName(user)}</b>`,
      `Platform role: <b>${user.role}</b>`,
      `Plan: <b>${user.plan}</b> (${PLAN_LIMIT[user.plan]})`,
      `Status: <b>${user.status}</b>`,
      `Language: <b>${user.language}</b>`,
      `AI mode: <b>${MODE_LABEL[user.aiMode]}</b>`,
      `Registered: <b>${esc(user.registeredAt || "just now")}</b>`,
      `AI memory consent: <b>${user.consentAt ? "given" : "not given"}</b>`,
      "",
      "<i>Your role is resolved from the server-side owner allowlist on every request,",
      "never from a stored value or a button press.</i>",
    ].join("\n"),
    keyboard: {
      inline_keyboard: [
        [
          { text: "⚙️ Settings", callback_data: "nx:m:set" },
          { text: "🧠 AI Mode", callback_data: "nx:m:ai" },
        ],
        back(view),
      ],
    },
  };
}

export function settingsScreen(view: NexusView): Screen {
  const lang = view.user.language;
  const langButton = (code: Language, label: string): Button => ({
    text: `${lang === code ? "✅" : "▫️"} ${label}`,
    callback_data: `nx:lang:${code}`,
  });
  return {
    text: [
      "⚙️ <b>SETTINGS</b>",
      "",
      `Language: <b>${lang}</b>`,
      "Menu labels and status lines follow this setting.",
      "",
      `AI mode: <b>${MODE_LABEL[view.user.aiMode]}</b>`,
      "",
      "Data controls (export, deletion, AI memory) arrive with Phase 7. Nothing is",
      "retained about you beyond this registry record.",
    ].join("\n"),
    keyboard: {
      inline_keyboard: [
        [langButton("en", "English"), langButton("bn", "বাংলা"), langButton("ar", "العربية")],
        [{ text: "🧠 AI Mode", callback_data: "nx:m:ai" }],
        back(view),
      ],
    },
  };
}

export function premiumScreen(view: NexusView): Screen {
  return {
    text: [
      "💎 <b>PREMIUM</b>",
      statusLine(view, "planned", 7),
      "",
      `Your plan: <b>${view.user.plan}</b> (${PLAN_LIMIT[view.user.plan]})`,
      "",
      "<b>Plans</b>",
      ...PLANS.map((plan) => `${plan} — ${PLAN_LIMIT[plan]}`),
      "",
      "No plan is purchasable in this build and no price is set. Telegram Stars",
      "invoices, entitlements and payment records arrive in Phase 7.",
    ].join("\n"),
    keyboard: { inline_keyboard: [back(view)] },
  };
}

export function supportScreen(view: NexusView): Screen {
  return {
    text: [
      "🎧 <b>SUPPORT</b>",
      statusLine(view, "planned", 7),
      "",
      "The help assistant and the ticket system arrive in Phase 7. Until then, the",
      "documented commands are the support surface: send /help.",
    ].join("\n"),
    keyboard: {
      inline_keyboard: [
        [{ text: "❓ Commands", callback_data: "nx:m:help" }],
        back(view),
      ],
    },
  };
}

export function ownerConsoleScreen(view: NexusView): Screen {
  if (!view.isOwner) return deniedScreen(view);
  const users = view.counts.usersExact
    ? `${view.counts.registeredUsers}`
    : `≥ ${view.counts.registeredUsers}`;
  return {
    text: [
      "👑 <b>GLOBAL OWNER CONSOLE</b>",
      "",
      `Bot: @${esc(view.botUsername)}`,
      `Build: ${view.build.version} · ${view.build.phase}`,
      `Source hash: <code>${esc(view.build.sourceHash)}</code>`,
      `Owners configured: <b>${view.ownerCount}</b>`,
      "",
      `Registered users: <b>${users}</b>`,
      `Groups: <b>${view.counts.groups}</b>`,
      `Channels: <b>${view.counts.channels}</b>`,
      `Forward routes: <b>${view.counts.routes}</b>`,
      "",
      "Owner commands: /panel · /status · /groups · /logs · /health",
      "Broadcast, feature flags, plans and audit export arrive in Phase 7.",
    ].join("\n"),
    keyboard: {
      inline_keyboard: [
        [
          { text: "📊 Intelligence", callback_data: "nx:m:ins" },
          { text: "🛡 Protection", callback_data: "nx:m:prot" },
        ],
        back(view),
      ],
    },
  };
}

export function helpScreen(view: NexusView): Screen {
  const lines = [
    "❓ <b>HELP</b>",
    "",
    "<b>Everyone</b>",
    "/start · /menu · /help · /id · /ping · /cancel",
  ];
  lines.push(
    "",
    "<b>Group</b>",
    "/rules · /appeal",
    "",
    "<b>Group administrators</b>",
    "/warn · /warnings · /mute · /unmute · /kick · /ban · /unban · /antispam · /filters · /links · /welcome · /settings",
  );
  if (view.isOwner) {
    lines.push(
      "",
      "<b>Owner, private chat</b>",
      "/admin · /panel · /status · /groups · /logs · /health · /channel · /forward",
    );
  }
  lines.push("", "<i>Every administrative command re-checks permission server-side on each use.</i>");
  return {
    text: lines.join("\n"),
    keyboard: { inline_keyboard: [back(view)] },
  };
}

export function deniedScreen(view: NexusView): Screen {
  return {
    text: `🔒 ${strings(view.user.language).notOwner}`,
    keyboard: { inline_keyboard: [back(view)] },
  };
}

export function closedScreen(view: NexusView): Screen {
  return { text: `✖️ ${strings(view.user.language).closed}` };
}

export function expiredScreen(view: NexusView): Screen {
  return { text: `⌛ ${strings(view.user.language).expired}` };
}

export function savedScreen(view: NexusView, note: string): Screen {
  return { text: `${strings(view.user.language).saved}\n\n${note}` };
}

/** The module each callback prefix opens. Owner is not a module: it is a gate. */
const MODULE_SCREENS: Record<string, (view: NexusView) => Screen> = {
  ai: aiScreen,
  com: communitiesScreen,
  prot: protectionScreen,
  auto: automationScreen,
  fwd: forwardScreen,
  appr: approvalScreen,
  studio: studioScreen,
  vault: vaultScreen,
  ins: insightScreen,
  tools: toolsScreen,
  acct: accountScreen,
  set: settingsScreen,
  prem: premiumScreen,
  support: supportScreen,
  help: helpScreen,
  owner: ownerConsoleScreen,
};

export const MODULE_KEYS = Object.keys(MODULE_SCREENS);

/**
 * Maps callback data to a screen. Returns null for anything unrecognised, so a stale
 * or forged button gets the expired notice instead of a screen it never earned.
 * Authorization is NOT decided here: the caller checks the presser first.
 */
export function resolveNexusScreen(view: NexusView, data: string): Screen | null {
  if (data === "nx:home") return mainScreen(view);
  if (data === "nx:close") return closedScreen(view);
  if (data.startsWith("nx:m:")) {
    const builder = MODULE_SCREENS[data.slice(5)];
    return builder ? builder(view) : null;
  }
  if (data.startsWith("nx:am:")) {
    const mode = data.slice(6) as AiMode;
    return AI_MODES.includes(mode) ? aiScreen(view) : null;
  }
  if (data.startsWith("nx:lang:")) {
    const language = data.slice(8) as Language;
    return STRINGS[language] ? settingsScreen(view) : null;
  }
  return null;
}

export function healthScreen(
  input: HealthInput & {
    communities?: { total: number; active: number; disconnected: number; missingPermissions: number };
    runtime?: { received: number; claimed: number; duplicates: number; ignored: number; refused: number; handlerFailures: number };
  },
): Screen {
  const { view } = input;
  const identity = input.botIdentity.ok
    ? `@${esc(input.botIdentity.username)} (id <code>${input.botIdentity.id}</code>)`
    : `❌ Telegram rejected the call: ${esc(input.botIdentity.reason)}`;
  const minutes = Math.floor(input.uptimeSeconds / 60);
  const uptime = minutes < 60 ? `${minutes}m` : `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
  return {
    text: [
      "🩺 <b>SYSTEM HEALTH</b>",
      "",
      `Bot identity: ${identity}`,
      `Build: ${view.build.version} · ${view.build.phase}`,
      `Source hash: <code>${esc(view.build.sourceHash)}</code>`,
      `Owners configured: <b>${view.ownerCount}</b>`,
      `Missing configuration: <b>${input.missingConfig.length === 0 ? "none" : input.missingConfig.join(", ")}</b>`,
      `Instance uptime: ${uptime}`,
      "",
      `Groups: <b>${view.counts.groups}</b> · Channels: <b>${view.counts.channels}</b> · Routes: <b>${view.counts.routes}</b>`,
      ...(input.communities
        ? [
            `Communities: <b>${input.communities.total}</b> · active <b>${input.communities.active}</b> · disconnected <b>${input.communities.disconnected}</b> · missing permissions <b>${input.communities.missingPermissions}</b>`,
          ]
        : []),
      ...(input.runtime
        ? [
            "",
            "<b>This instance</b> (resets on cold start)",
            `Updates: received <b>${input.runtime.received}</b> · claimed <b>${input.runtime.claimed}</b> · duplicates <b>${input.runtime.duplicates}</b>`,
            `Refused <b>${input.runtime.refused}</b> · handler failures <b>${input.runtime.handlerFailures}</b> · ignored <b>${input.runtime.ignored}</b>`,
          ]
        : []),
      "",
      "Uptime is this instance's, not a platform guarantee. Updates are claimed durably",
      "before any work, so a retried delivery is never processed twice.",
    ].join("\n"),
    keyboard: { inline_keyboard: [back(view)] },
  };
}
