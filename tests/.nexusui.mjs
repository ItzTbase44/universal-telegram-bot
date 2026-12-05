// src/lib/rbac.ts
var PLATFORM_ROLES = [
  "SUPER_OWNER",
  "GLOBAL_OWNER",
  "GLOBAL_ADMIN",
  "SECURITY_ADMIN",
  "AUTOMATION_ADMIN",
  "CONTENT_ADMIN",
  "SUPPORT_ADMIN",
  "COMMUNITY_ADMIN",
  "PREMIUM_USER",
  "STANDARD_USER",
  "SUSPENDED_USER"
];
var ALL = [
  "owners.manage",
  "admins.manage",
  "roles.manage",
  "entitlements.manage",
  "communities.manage",
  "guard.manage",
  "relay.manage",
  "gate.manage",
  "flow.manage",
  "studio.publish",
  "vault.manage",
  "support.manage",
  "insight.view",
  "ai.use",
  "journal.view",
  "system.health"
];
var ROLE_PERMISSIONS = {
  SUPER_OWNER: ALL,
  GLOBAL_OWNER: ALL.filter((permission) => permission !== "owners.manage"),
  GLOBAL_ADMIN: ["admins.manage", "roles.manage", "communities.manage", "guard.manage", "relay.manage", "gate.manage", "flow.manage", "studio.publish", "vault.manage", "support.manage", "insight.view", "ai.use", "journal.view", "system.health"],
  SECURITY_ADMIN: ["guard.manage", "gate.manage", "journal.view", "system.health"],
  AUTOMATION_ADMIN: ["relay.manage", "flow.manage", "journal.view", "system.health"],
  CONTENT_ADMIN: ["studio.publish", "vault.manage", "journal.view"],
  SUPPORT_ADMIN: ["support.manage", "insight.view"],
  COMMUNITY_ADMIN: ["communities.manage", "gate.manage", "insight.view"],
  PREMIUM_USER: ["ai.use", "insight.view"],
  STANDARD_USER: [],
  SUSPENDED_USER: []
};

// src/lib/users.ts
var ROLES = [...PLATFORM_ROLES];
var AI_MODES = ["assistant", "copilot", "autopilot", "shadow"];
var PLANS = ["FREE", "PRO", "BUSINESS", "ENTERPRISE", "LIFETIME_PREMIUM"];
var USER_STATE_TTL_MS = 15 * 60 * 1e3;
var LAST_SEEN_WRITE_MS = 10 * 60 * 1e3;

// src/ui/nexus.ts
var esc = (value) => value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
var MODE_LABEL = {
  assistant: "Assistant",
  copilot: "Co-Pilot",
  autopilot: "Auto-Pilot",
  shadow: "Shadow"
};
var MODE_NOTE = {
  assistant: "Answers questions and recommends actions. Executes nothing.",
  copilot: "Prepares action proposals and waits for an administrator to approve.",
  autopilot: "Runs only pre-authorized, bounded, low-risk actions.",
  shadow: "Records what it would have done. Executes nothing."
};
var PLAN_LIMIT = {
  FREE: "1 community \xB7 basic protection",
  PRO: "5 communities \xB7 automation \xB7 AI",
  BUSINESS: "25 communities \xB7 forwarding \xB7 analytics",
  ENTERPRISE: "custom limits",
  LIFETIME_PREMIUM: "permanent \xB7 unlimited internal entitlements"
};
var STRINGS = {
  en: {
    title: "IT'z GCM \u2014 NEXUS",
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
    privateOnly: "Open this in a private chat with the bot."
  },
  bn: {
    title: "IT'z GCM \u2014 NEXUS",
    welcome: "\u0986\u09AA\u09A8\u09BE\u09B0 \u09AC\u09C1\u09A6\u09CD\u09A7\u09BF\u09AE\u09BE\u09A8 \u0995\u09AE\u09BF\u0989\u09A8\u09BF\u099F\u09BF \u09AE\u09CD\u09AF\u09BE\u09A8\u09C7\u099C\u09AE\u09C7\u09A8\u09CD\u099F \u09B8\u09BF\u09B8\u09CD\u099F\u09C7\u09AE\u09C7 \u09B8\u09CD\u09AC\u09BE\u0997\u09A4\u09AE\u0964",
    account: "\u0985\u09CD\u09AF\u09BE\u0995\u09BE\u0989\u09A8\u09CD\u099F",
    communities: "\u0995\u09AE\u09BF\u0989\u09A8\u09BF\u099F\u09BF",
    aiMode: "\u098F\u0986\u0987 \u09AE\u09CB\u09A1",
    plan: "\u09AA\u09CD\u09B2\u09CD\u09AF\u09BE\u09A8",
    select: "\u0986\u09AA\u09A8\u09BE\u09B0 \u09AA\u099B\u09A8\u09CD\u09A6\u09C7\u09B0 \u09AE\u09A1\u09BF\u0989\u09B2 \u09AC\u09C7\u099B\u09C7 \u09A8\u09BF\u09A8:",
    close: "\u09AC\u09A8\u09CD\u09A7 \u0995\u09B0\u09C1\u09A8",
    back: "\u09AA\u09C7\u099B\u09A8\u09C7",
    home: "\u09B9\u09CB\u09AE",
    ownerConsole: "\u0997\u09CD\u09B2\u09CB\u09AC\u09BE\u09B2 \u0993\u09A8\u09BE\u09B0 \u0995\u09A8\u09B8\u09CB\u09B2",
    live: "\u09B8\u0995\u09CD\u09B0\u09BF\u09AF\u09BC",
    readOnly: "\u09B6\u09C1\u09A7\u09C1 \u09AA\u09A1\u09BC\u09BE\u09B0 \u09AA\u09C2\u09B0\u09CD\u09AC\u09B0\u09C2\u09AA",
    planned: "\u098F\u0996\u09A8\u09CB \u09A4\u09C8\u09B0\u09BF \u09B9\u09AF\u09BC\u09A8\u09BF",
    phase: "\u09AA\u09B0\u09CD\u09AF\u09BE\u09AF\u09BC",
    saved: "\u09B8\u0982\u09B0\u0995\u09CD\u09B7\u09BF\u09A4\u0964",
    closed: "\u09AE\u09C7\u09A8\u09C1 \u09AC\u09A8\u09CD\u09A7 \u09B9\u09AF\u09BC\u09C7\u099B\u09C7\u0964 \u0986\u09AC\u09BE\u09B0 \u0996\u09C1\u09B2\u09A4\u09C7 /menu \u09AA\u09BE\u09A0\u09BE\u09A8\u0964",
    expired: "\u098F\u0987 \u09AE\u09C7\u09A8\u09C1 \u09AA\u09C1\u09B0\u09CB\u09A8\u09CB\u0964 \u09A8\u09A4\u09C1\u09A8 \u09AE\u09C7\u09A8\u09C1 \u0996\u09C1\u09B2\u09A4\u09C7 /menu \u09AA\u09BE\u09A0\u09BE\u09A8\u0964",
    notOwner: "\u098F\u0987 \u0985\u0982\u09B6 \u09B6\u09C1\u09A7\u09C1 \u09AC\u099F \u09AE\u09BE\u09B2\u09BF\u0995\u09C7\u09B0 \u099C\u09A8\u09CD\u09AF\u0964",
    thisChat: "\u098F\u0987 \u099A\u09CD\u09AF\u09BE\u099F",
    privateOnly: "\u098F\u099F\u09BF \u09AC\u099F\u09C7\u09B0 \u09B8\u09BE\u09A5\u09C7 \u09AA\u09CD\u09B0\u09BE\u0987\u09AD\u09C7\u099F \u099A\u09CD\u09AF\u09BE\u099F\u09C7 \u0996\u09C1\u09B2\u09C1\u09A8\u0964"
  },
  ar: {
    title: "IT'z GCM \u2014 NEXUS",
    welcome: "\u0645\u0631\u062D\u0628\u064B\u0627 \u0628\u0643 \u0641\u064A \u0646\u0638\u0627\u0645 \u0625\u062F\u0627\u0631\u0629 \u0627\u0644\u0645\u062C\u062A\u0645\u0639\u0627\u062A \u0627\u0644\u0630\u0643\u064A.",
    account: "\u0627\u0644\u062D\u0633\u0627\u0628",
    communities: "\u0627\u0644\u0645\u062C\u062A\u0645\u0639\u0627\u062A",
    aiMode: "\u0648\u0636\u0639 \u0627\u0644\u0630\u0643\u0627\u0621",
    plan: "\u0627\u0644\u062E\u0637\u0629",
    select: "\u0627\u062E\u062A\u0631 \u0627\u0644\u0648\u062D\u062F\u0629 \u0627\u0644\u062A\u064A \u062A\u0631\u064A\u062F\u0647\u0627:",
    close: "\u0625\u063A\u0644\u0627\u0642",
    back: "\u0631\u062C\u0648\u0639",
    home: "\u0627\u0644\u0631\u0626\u064A\u0633\u064A\u0629",
    ownerConsole: "\u0644\u0648\u062D\u0629 \u0627\u0644\u0645\u0627\u0644\u0643 \u0627\u0644\u0639\u0627\u0645\u0629",
    live: "\u0645\u0641\u0639\u0651\u0644",
    readOnly: "\u0639\u0631\u0636 \u0644\u0644\u0642\u0631\u0627\u0621\u0629 \u0641\u0642\u0637",
    planned: "\u0644\u0645 \u064A\u064F\u0628\u0646\u064E \u0628\u0639\u062F",
    phase: "\u0627\u0644\u0645\u0631\u062D\u0644\u0629",
    saved: "\u062A\u0645 \u0627\u0644\u062D\u0641\u0638.",
    closed: "\u062A\u0645 \u0625\u063A\u0644\u0627\u0642 \u0627\u0644\u0642\u0627\u0626\u0645\u0629. \u0623\u0631\u0633\u0644 /menu \u0644\u0641\u062A\u062D\u0647\u0627 \u0645\u0646 \u062C\u062F\u064A\u062F.",
    expired: "\u0647\u0630\u0647 \u0627\u0644\u0642\u0627\u0626\u0645\u0629 \u0642\u062F\u064A\u0645\u0629. \u0623\u0631\u0633\u0644 /menu \u0644\u0641\u062A\u062D \u0642\u0627\u0626\u0645\u0629 \u062C\u062F\u064A\u062F\u0629.",
    notOwner: "\u0647\u0630\u0627 \u0627\u0644\u0642\u0633\u0645 \u0645\u062E\u0635\u0635 \u0644\u0645\u0627\u0644\u0643 \u0627\u0644\u0628\u0648\u062A \u0641\u0642\u0637.",
    thisChat: "\u0647\u0630\u0647 \u0627\u0644\u0645\u062D\u0627\u062F\u062B\u0629",
    privateOnly: "\u0627\u0641\u062A\u062D \u0647\u0630\u0627 \u0641\u064A \u0645\u062D\u0627\u062F\u062B\u0629 \u062E\u0627\u0635\u0629 \u0645\u0639 \u0627\u0644\u0628\u0648\u062A."
  }
};
function strings(language) {
  return STRINGS[language] ?? STRINGS.en;
}
var back = (view, target = "nx:home") => [
  { text: `\u25C0\uFE0F ${strings(view.user.language).back}`, callback_data: target },
  { text: `\u{1F3E0} ${strings(view.user.language).home}`, callback_data: "nx:home" }
];
var closeButton = (view) => [
  { text: `\u2716\uFE0F ${strings(view.user.language).close}`, callback_data: "nx:close" }
];
function statusLine(view, status, phase) {
  const s = strings(view.user.language);
  const label = status === "live" ? `\u{1F7E2} ${s.live}` : status === "readOnly" ? `\u{1F7E1} ${s.readOnly}` : `\u26AA\uFE0F ${s.planned}`;
  return `${label} \xB7 ${s.phase} ${phase}`;
}
function accountName(user) {
  if (user.username) return `@${esc(user.username)}`;
  if (user.firstName) return esc(user.firstName);
  return String(user.userId);
}
function mainScreen(view) {
  const s = strings(view.user.language);
  const rows = [
    [
      { text: "\u{1F9E0} NEXUS AI", callback_data: "nx:m:ai" },
      { text: "\u{1F310} My Communities", callback_data: "nx:m:com" }
    ],
    [
      { text: "\u{1F6E1} Protection", callback_data: "nx:m:prot" },
      { text: "\u26A1 Automation", callback_data: "nx:m:auto" }
    ],
    [
      { text: "\u{1F504} Auto Forward", callback_data: "nx:m:fwd" },
      { text: "\u2705 Auto Approval", callback_data: "nx:m:appr" }
    ],
    [
      { text: "\u{1F3A8} Content Studio", callback_data: "nx:m:studio" },
      { text: "\u{1F510} File Vault", callback_data: "nx:m:vault" }
    ],
    [
      { text: "\u{1F4CA} Intelligence", callback_data: "nx:m:ins" },
      { text: "\u{1F9E9} Smart Tools", callback_data: "nx:m:tools" }
    ],
    [
      { text: "\u{1F464} My Account", callback_data: "nx:m:acct" },
      { text: "\u2699\uFE0F Settings", callback_data: "nx:m:set" }
    ],
    [
      { text: "\u{1F48E} Premium", callback_data: "nx:m:prem" },
      { text: "\u{1F3A7} Support", callback_data: "nx:m:support" }
    ]
  ];
  if (view.isOwner) rows.push([{ text: "\u{1F451} Global Owner Console", callback_data: "nx:m:owner" }]);
  rows.push(closeButton(view));
  return {
    text: [
      `\u{1F6E1}\uFE0F <b>${s.title}</b>`,
      "",
      s.welcome,
      "",
      `${s.account}: <b>${accountName(view.user)}</b>`,
      `${s.communities}: <b>${view.counts.groups}</b>`,
      `${s.aiMode}: <b>${MODE_LABEL[view.user.aiMode]}</b>`,
      `${s.plan}: <b>${view.user.plan}</b>`,
      "",
      s.select
    ].join("\n"),
    keyboard: { inline_keyboard: rows }
  };
}
function aiScreen(view) {
  const modeRows = AI_MODES.map((mode) => [
    {
      text: `${view.user.aiMode === mode ? "\u2705" : "\u25AB\uFE0F"} ${MODE_LABEL[mode]}`,
      callback_data: `nx:am:${mode}`
    }
  ]);
  return {
    text: [
      "\u{1F9E0} <b>NEXUS AI</b>",
      statusLine(view, "planned", 4),
      "",
      `Selected mode: <b>${MODE_LABEL[view.user.aiMode]}</b>`,
      `<i>${MODE_NOTE[view.user.aiMode]}</i>`,
      "",
      "Your mode choice is stored now. The AI engine, provider connection and the",
      "typed action executor arrive in Phase 4, so nothing here answers or acts yet."
    ].join("\n"),
    keyboard: { inline_keyboard: [...modeRows, back(view)] }
  };
}
function communitiesScreen(view) {
  return {
    text: [
      "\u{1F310} <b>MY COMMUNITIES</b>",
      statusLine(view, "readOnly", 2),
      "",
      `Groups registered: <b>${view.counts.groups}</b>`,
      `Channels registered: <b>${view.counts.channels}</b>`,
      "",
      "Registration is live: add the bot to a group as administrator, then send",
      "/register there. Channels use /addchannel. Full community management,",
      "templates and the Permission Doctor land in Phase 2."
    ].join("\n"),
    keyboard: { inline_keyboard: [back(view)] }
  };
}
function protectionScreen(view) {
  return {
    text: [
      "\u{1F6E1} <b>PROTECTION</b>",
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
      "<i>Counters are bounded reads, so they are lower bounds, not totals.</i>"
    ].join("\n"),
    keyboard: { inline_keyboard: [back(view)] }
  };
}
function automationScreen(view) {
  return {
    text: [
      "\u26A1 <b>AUTOMATION</b>",
      statusLine(view, "planned", 5),
      "",
      "No workflow engine is deployed in this build, so there is nothing to list and",
      "nothing is executing. WHEN \u2192 IF \u2192 THEN flows, dry run, shadow mode and the",
      "execution log arrive in Phase 5."
    ].join("\n"),
    keyboard: { inline_keyboard: [back(view)] }
  };
}
function forwardScreen(view) {
  return {
    text: [
      "\u{1F504} <b>AUTO FORWARD</b>",
      statusLine(view, "live", 3),
      "",
      `Forward routes configured: <b>${view.counts.routes}</b>`,
      "",
      "Routes are managed by the owner with /forward, /addroute, /routes and /routeinfo.",
      "Delivery is recorded as sent, failed or uncertain, and an uncertain delivery is",
      "never retried and never reported as failed."
    ].join("\n"),
    keyboard: { inline_keyboard: [back(view)] }
  };
}
function approvalScreen(view) {
  return {
    text: [
      "\u2705 <b>AUTO APPROVAL</b>",
      statusLine(view, "planned", 3),
      "",
      "Join request handling is not deployed yet. When it is, every request the bot",
      "receives will be stored and shown here with its decision and history.",
      "",
      "<i>Telegram does not expose a complete historical list of join requests, so this",
      "screen will only ever show what the bot actually received.</i>"
    ].join("\n"),
    keyboard: { inline_keyboard: [back(view)] }
  };
}
function studioScreen(view) {
  return {
    text: [
      "\u{1F3A8} <b>CONTENT STUDIO</b>",
      statusLine(view, "planned", 6),
      "",
      "Post drafting, media albums, templates and scheduled publishing arrive in Phase 6.",
      "No post can be published from this build."
    ].join("\n"),
    keyboard: { inline_keyboard: [back(view)] }
  };
}
function vaultScreen(view) {
  return {
    text: [
      "\u{1F510} <b>FILE VAULT</b>",
      statusLine(view, "planned", 6),
      "",
      "Private file storage, expiring share links and access history arrive in Phase 6.",
      "Nothing is stored for you yet."
    ].join("\n"),
    keyboard: { inline_keyboard: [back(view)] }
  };
}
function insightScreen(view) {
  const users = view.counts.usersExact ? `${view.counts.registeredUsers}` : `\u2265 ${view.counts.registeredUsers}`;
  return {
    text: [
      "\u{1F4CA} <b>INTELLIGENCE</b>",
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
      "Reports, CSV export and the Health Score arrive in Phase 6."
    ].join("\n"),
    keyboard: { inline_keyboard: [back(view)] }
  };
}
function toolsScreen(view) {
  return {
    text: [
      "\u{1F9E9} <b>SMART TOOLS</b>",
      statusLine(view, "planned", 5),
      "",
      "Permission Doctor, Community DNA, Time Machine, Smart Clone, Shadow Mode and the",
      "AI Conflict Detector arrive with Phases 2 to 5. None of them is active yet."
    ].join("\n"),
    keyboard: { inline_keyboard: [back(view)] }
  };
}
function accountScreen(view) {
  const user = view.user;
  return {
    text: [
      "\u{1F464} <b>MY ACCOUNT</b>",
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
      "never from a stored value or a button press.</i>"
    ].join("\n"),
    keyboard: {
      inline_keyboard: [
        [
          { text: "\u2699\uFE0F Settings", callback_data: "nx:m:set" },
          { text: "\u{1F9E0} AI Mode", callback_data: "nx:m:ai" }
        ],
        back(view)
      ]
    }
  };
}
function settingsScreen(view) {
  const lang = view.user.language;
  const langButton = (code, label) => ({
    text: `${lang === code ? "\u2705" : "\u25AB\uFE0F"} ${label}`,
    callback_data: `nx:lang:${code}`
  });
  return {
    text: [
      "\u2699\uFE0F <b>SETTINGS</b>",
      "",
      `Language: <b>${lang}</b>`,
      "Menu labels and status lines follow this setting.",
      "",
      `AI mode: <b>${MODE_LABEL[view.user.aiMode]}</b>`,
      "",
      "Data controls (export, deletion, AI memory) arrive with Phase 7. Nothing is",
      "retained about you beyond this registry record."
    ].join("\n"),
    keyboard: {
      inline_keyboard: [
        [langButton("en", "English"), langButton("bn", "\u09AC\u09BE\u0982\u09B2\u09BE"), langButton("ar", "\u0627\u0644\u0639\u0631\u0628\u064A\u0629")],
        [{ text: "\u{1F9E0} AI Mode", callback_data: "nx:m:ai" }],
        back(view)
      ]
    }
  };
}
function premiumScreen(view) {
  return {
    text: [
      "\u{1F48E} <b>PREMIUM</b>",
      statusLine(view, "planned", 7),
      "",
      `Your plan: <b>${view.user.plan}</b> (${PLAN_LIMIT[view.user.plan]})`,
      "",
      "<b>Plans</b>",
      ...PLANS.map((plan) => `${plan} \u2014 ${PLAN_LIMIT[plan]}`),
      "",
      "No plan is purchasable in this build and no price is set. Telegram Stars",
      "invoices, entitlements and payment records arrive in Phase 7."
    ].join("\n"),
    keyboard: { inline_keyboard: [back(view)] }
  };
}
function supportScreen(view) {
  return {
    text: [
      "\u{1F3A7} <b>SUPPORT</b>",
      statusLine(view, "planned", 7),
      "",
      "The help assistant and the ticket system arrive in Phase 7. Until then, the",
      "documented commands are the support surface: send /help."
    ].join("\n"),
    keyboard: {
      inline_keyboard: [
        [{ text: "\u2753 Commands", callback_data: "nx:m:help" }],
        back(view)
      ]
    }
  };
}
function ownerConsoleScreen(view) {
  if (!view.isOwner) return deniedScreen(view);
  const users = view.counts.usersExact ? `${view.counts.registeredUsers}` : `\u2265 ${view.counts.registeredUsers}`;
  return {
    text: [
      "\u{1F451} <b>GLOBAL OWNER CONSOLE</b>",
      "",
      `Bot: @${esc(view.botUsername)}`,
      `Build: ${view.build.version} \xB7 ${view.build.phase}`,
      `Source hash: <code>${esc(view.build.sourceHash)}</code>`,
      `Owners configured: <b>${view.ownerCount}</b>`,
      "",
      `Registered users: <b>${users}</b>`,
      `Groups: <b>${view.counts.groups}</b>`,
      `Channels: <b>${view.counts.channels}</b>`,
      `Forward routes: <b>${view.counts.routes}</b>`,
      "",
      "Owner commands: /panel \xB7 /status \xB7 /groups \xB7 /logs \xB7 /health",
      "Broadcast, feature flags, plans and audit export arrive in Phase 7."
    ].join("\n"),
    keyboard: {
      inline_keyboard: [
        [
          { text: "\u{1F4CA} Intelligence", callback_data: "nx:m:ins" },
          { text: "\u{1F6E1} Protection", callback_data: "nx:m:prot" }
        ],
        back(view)
      ]
    }
  };
}
function helpScreen(view) {
  const lines = [
    "\u2753 <b>HELP</b>",
    "",
    "<b>Everyone</b>",
    "/start \xB7 /menu \xB7 /help \xB7 /id \xB7 /ping \xB7 /cancel"
  ];
  lines.push(
    "",
    "<b>Group</b>",
    "/rules \xB7 /appeal",
    "",
    "<b>Group administrators</b>",
    "/warn \xB7 /warnings \xB7 /mute \xB7 /unmute \xB7 /kick \xB7 /ban \xB7 /unban \xB7 /antispam \xB7 /filters \xB7 /links \xB7 /welcome \xB7 /settings"
  );
  if (view.isOwner) {
    lines.push(
      "",
      "<b>Owner, private chat</b>",
      "/admin \xB7 /panel \xB7 /status \xB7 /groups \xB7 /logs \xB7 /health \xB7 /channel \xB7 /forward"
    );
  }
  lines.push("", "<i>Every administrative command re-checks permission server-side on each use.</i>");
  return {
    text: lines.join("\n"),
    keyboard: { inline_keyboard: [back(view)] }
  };
}
function deniedScreen(view) {
  return {
    text: `\u{1F512} ${strings(view.user.language).notOwner}`,
    keyboard: { inline_keyboard: [back(view)] }
  };
}
function closedScreen(view) {
  return { text: `\u2716\uFE0F ${strings(view.user.language).closed}` };
}
function expiredScreen(view) {
  return { text: `\u231B ${strings(view.user.language).expired}` };
}
function savedScreen(view, note) {
  return { text: `${strings(view.user.language).saved}

${note}` };
}
var MODULE_SCREENS = {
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
  owner: ownerConsoleScreen
};
var MODULE_KEYS = Object.keys(MODULE_SCREENS);
function resolveNexusScreen(view, data) {
  if (data === "nx:home") return mainScreen(view);
  if (data === "nx:close") return closedScreen(view);
  if (data.startsWith("nx:m:")) {
    const builder = MODULE_SCREENS[data.slice(5)];
    return builder ? builder(view) : null;
  }
  if (data.startsWith("nx:am:")) {
    const mode = data.slice(6);
    return AI_MODES.includes(mode) ? aiScreen(view) : null;
  }
  if (data.startsWith("nx:lang:")) {
    const language = data.slice(8);
    return STRINGS[language] ? settingsScreen(view) : null;
  }
  return null;
}
function healthScreen(input) {
  const { view } = input;
  const identity = input.botIdentity.ok ? `@${esc(input.botIdentity.username)} (id <code>${input.botIdentity.id}</code>)` : `\u274C Telegram rejected the call: ${esc(input.botIdentity.reason)}`;
  const minutes = Math.floor(input.uptimeSeconds / 60);
  const uptime = minutes < 60 ? `${minutes}m` : `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
  return {
    text: [
      "\u{1FA7A} <b>SYSTEM HEALTH</b>",
      "",
      `Bot identity: ${identity}`,
      `Build: ${view.build.version} \xB7 ${view.build.phase}`,
      `Source hash: <code>${esc(view.build.sourceHash)}</code>`,
      `Owners configured: <b>${view.ownerCount}</b>`,
      `Missing configuration: <b>${input.missingConfig.length === 0 ? "none" : input.missingConfig.join(", ")}</b>`,
      `Instance uptime: ${uptime}`,
      "",
      `Groups: <b>${view.counts.groups}</b> \xB7 Channels: <b>${view.counts.channels}</b> \xB7 Routes: <b>${view.counts.routes}</b>`,
      ...input.communities ? [
        `Communities: <b>${input.communities.total}</b> \xB7 active <b>${input.communities.active}</b> \xB7 disconnected <b>${input.communities.disconnected}</b> \xB7 missing permissions <b>${input.communities.missingPermissions}</b>`
      ] : [],
      ...input.runtime ? [
        "",
        "<b>This instance</b> (resets on cold start)",
        `Updates: received <b>${input.runtime.received}</b> \xB7 claimed <b>${input.runtime.claimed}</b> \xB7 duplicates <b>${input.runtime.duplicates}</b>`,
        `Refused <b>${input.runtime.refused}</b> \xB7 handler failures <b>${input.runtime.handlerFailures}</b> \xB7 ignored <b>${input.runtime.ignored}</b>`
      ] : [],
      "",
      "Uptime is this instance's, not a platform guarantee. Updates are claimed durably",
      "before any work, so a retried delivery is never processed twice."
    ].join("\n"),
    keyboard: { inline_keyboard: [back(view)] }
  };
}
export {
  MODULE_KEYS,
  accountScreen,
  aiScreen,
  approvalScreen,
  automationScreen,
  closedScreen,
  communitiesScreen,
  deniedScreen,
  expiredScreen,
  forwardScreen,
  healthScreen,
  helpScreen,
  insightScreen,
  mainScreen,
  ownerConsoleScreen,
  premiumScreen,
  protectionScreen,
  resolveNexusScreen,
  savedScreen,
  settingsScreen,
  strings,
  studioScreen,
  supportScreen,
  toolsScreen,
  vaultScreen
};
