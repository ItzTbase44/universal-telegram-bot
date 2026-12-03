// src/lib/telegram.ts
function isGroupType(type) {
  return type === "group" || type === "supergroup";
}

// src/middleware/audit.ts
async function safeAudit(deps, event) {
  try {
    await deps.audit(event);
  } catch (error) {
    deps.log.warn("audit sink failed", { error: String(error), action: event.action });
  }
}
function buildEvent(deps, input) {
  return { ...input, at: (/* @__PURE__ */ new Date()).toISOString() };
}

// src/lib/community-doctor.ts
var CAPABILITY_FEATURES = {
  send_messages: ["welcome", "goodbye", "announcements", "reports"],
  delete_messages: ["anti-spam", "filters", "moderation"],
  restrict_members: ["anti-spam", "moderation", "captcha"],
  invite_users: ["join requests", "invite links", "auto approval"],
  pin_messages: ["announcements", "rules"],
  manage_topics: ["forum topics"],
  post_messages: ["content studio", "scheduled posts"],
  edit_posts: ["content studio", "post editing"]
};
function requiredCapabilities(chatType) {
  if (chatType === "channel") {
    return ["post_messages", "edit_posts", "delete_messages", "invite_users"];
  }
  return ["send_messages", "delete_messages", "restrict_members", "invite_users", "pin_messages", "manage_topics"];
}
var RIGHT_FOR = {
  send_messages: "can_send_messages",
  delete_messages: "can_delete_messages",
  restrict_members: "can_restrict_members",
  invite_users: "can_invite_users",
  pin_messages: "can_pin_messages",
  manage_topics: "can_manage_topics",
  post_messages: "can_post_messages",
  edit_posts: "can_edit_messages"
};
function isAdminRights(rights) {
  const status = String(rights?.status ?? "");
  return status === "administrator" || status === "creator";
}
function isPresent(rights) {
  const status = String(rights?.status ?? "");
  return status !== "" && status !== "left" && status !== "kicked";
}
function holds(rights, capability) {
  if (!rights) return false;
  if (rights.status === "creator") return true;
  if (RIGHT_FOR[capability] === "can_send_messages") {
    if (rights.status === "administrator" || rights.status === "creator" || rights.status === "member") {
      return true;
    }
    if (rights.status === "restricted") return rights.can_send_messages === true;
    return false;
  }
  return rights[RIGHT_FOR[capability]] === true;
}
var FIX_TEXT = {
  send_messages: "Let the bot send messages (unmute it or remove its restriction).",
  delete_messages: "Promote the bot with Delete messages.",
  restrict_members: "Promote the bot with Restrict members.",
  invite_users: "Promote the bot with Invite users via link.",
  pin_messages: "Promote the bot with Pin messages.",
  manage_topics: "Promote the bot with Manage topics.",
  post_messages: "Promote the bot to post in this channel.",
  edit_posts: "Promote the bot with Edit messages of others."
};
function evaluateDoctor(input) {
  const required = requiredCapabilities(input.chatType);
  const granted = [];
  const missing = [];
  for (const capability of required) {
    if (holds(input.bot, capability)) granted.push(capability);
    else missing.push(capability);
  }
  const affected = missing.map((capability) => ({
    capability,
    features: CAPABILITY_FEATURES[capability] ?? []
  }));
  const fixes = [];
  if (!isPresent(input.bot)) {
    fixes.push("Add the bot to this community first: it is not a member.");
  } else if (!isAdminRights(input.bot)) {
    fixes.push("Promote the bot to administrator with the rights below.");
  }
  for (const capability of missing) fixes.push(FIX_TEXT[capability]);
  if (!isAdminRights(input.user)) {
    fixes.push("Only a Telegram administrator of this community can change these settings.");
  }
  return {
    botPresent: isPresent(input.bot),
    botAdmin: isAdminRights(input.bot),
    userAdmin: isAdminRights(input.user),
    granted,
    missing,
    affected,
    fixes,
    ok: missing.length === 0 && isAdminRights(input.bot)
  };
}
function doctorHeadline(report) {
  if (!report.botPresent) return "bot not in community";
  if (!report.botAdmin) return "bot is not administrator";
  if (report.missing.length === 0) return "all permissions granted";
  return `${report.missing.length} permission(s) missing`;
}

// src/commands/communities.ts
function uiLang(value) {
  const code = String(value ?? "").toLowerCase();
  if (code.startsWith("bn")) return "bn";
  if (code.startsWith("ar")) return "ar";
  return "en";
}
var EN = {
  title: "\u{1F310} NEXUS COMMUNITY",
  my_groups: "My Groups",
  my_channels: "My Channels",
  all: "All Communities",
  connect_group: "Connect Group",
  connect_channel: "Connect Channel",
  favorites: "Favorites",
  search: "Community Search",
  attention: "Requiring Attention",
  back: "\u2B05\uFE0F Back",
  empty: "No communities yet. Add the bot to a group or channel, then open this menu again.",
  page: "Page",
  details: "Community",
  doctor: "\u{1FA7A} Permission Doctor",
  refresh: "\u{1F504} Refresh permissions",
  favorite: "\u2B50 Favorite",
  unfavorite: "\u2605 Remove favorite",
  denied: "You are not an administrator of this community.",
  not_admin: "bot is not administrator",
  bot_not_member: "bot not in community",
  status: "Status",
  type: "Type",
  members: "Members",
  language: "Language",
  timezone: "Timezone",
  features: "Enabled features",
  granted: "Granted",
  missing: "Missing",
  fixes: "Recommended fixes",
  affected: "Affected features",
  search_hint: "Send /communities followed by part of the name, for example /communities news.",
  no_match: "No community matches that name.",
  config_title: "\u2699\uFE0F Configuration",
  group_only: "This command works inside a group or channel, or from /communities.",
  save_favorite: "Favorite updated.",
  unknown: "not available"
};
var BN = {
  ...EN,
  title: "\u{1F310} \u09A8\u09C7\u0995\u09CD\u09B8\u09BE\u09B8 \u0995\u09AE\u09BF\u0989\u09A8\u09BF\u099F\u09BF",
  my_groups: "\u0986\u09AE\u09BE\u09B0 \u0997\u09CD\u09B0\u09C1\u09AA",
  my_channels: "\u0986\u09AE\u09BE\u09B0 \u099A\u09CD\u09AF\u09BE\u09A8\u09C7\u09B2",
  all: "\u09B8\u09AC \u0995\u09AE\u09BF\u0989\u09A8\u09BF\u099F\u09BF",
  connect_group: "\u0997\u09CD\u09B0\u09C1\u09AA \u09AF\u09CB\u0997 \u0995\u09B0\u09C1\u09A8",
  connect_channel: "\u099A\u09CD\u09AF\u09BE\u09A8\u09C7\u09B2 \u09AF\u09CB\u0997 \u0995\u09B0\u09C1\u09A8",
  favorites: "\u09AA\u09CD\u09B0\u09BF\u09AF\u09BC",
  search: "\u0995\u09AE\u09BF\u0989\u09A8\u09BF\u099F\u09BF \u0996\u09C1\u0981\u099C\u09C1\u09A8",
  attention: "\u09AE\u09A8\u09CB\u09AF\u09CB\u0997 \u09AA\u09CD\u09B0\u09AF\u09BC\u09CB\u099C\u09A8",
  back: "\u2B05\uFE0F \u09AB\u09BF\u09B0\u09C7 \u09AF\u09BE\u09A8",
  empty: "\u098F\u0996\u09A8\u09CB \u0995\u09CB\u09A8\u09CB \u0995\u09AE\u09BF\u0989\u09A8\u09BF\u099F\u09BF \u09A8\u09C7\u0987\u0964 \u09AC\u099F\u0995\u09C7 \u0997\u09CD\u09B0\u09C1\u09AA \u09AC\u09BE \u099A\u09CD\u09AF\u09BE\u09A8\u09C7\u09B2\u09C7 \u09AF\u09CB\u0997 \u0995\u09B0\u09C1\u09A8\u0964",
  page: "\u09AA\u09C3\u09B7\u09CD\u09A0\u09BE",
  details: "\u0995\u09AE\u09BF\u0989\u09A8\u09BF\u099F\u09BF",
  doctor: "\u{1FA7A} \u09AA\u09BE\u09B0\u09AE\u09BF\u09B6\u09A8 \u09A1\u09BE\u0995\u09CD\u09A4\u09BE\u09B0",
  refresh: "\u{1F504} \u09AA\u09BE\u09B0\u09AE\u09BF\u09B6\u09A8 \u09B0\u09BF\u09AB\u09CD\u09B0\u09C7\u09B6",
  favorite: "\u2B50 \u09AA\u09CD\u09B0\u09BF\u09AF\u09BC \u09A4\u09BE\u09B2\u09BF\u0995\u09BE\u09AF\u09BC",
  unfavorite: "\u2605 \u09AA\u09CD\u09B0\u09BF\u09AF\u09BC \u09A5\u09C7\u0995\u09C7 \u09B8\u09B0\u09BE\u09A8",
  denied: "\u0986\u09AA\u09A8\u09BF \u098F\u0987 \u0995\u09AE\u09BF\u0989\u09A8\u09BF\u099F\u09BF\u09B0 \u0985\u09CD\u09AF\u09BE\u09A1\u09AE\u09BF\u09A8 \u09A8\u09A8\u0964",
  status: "\u0985\u09AC\u09B8\u09CD\u09A5\u09BE",
  type: "\u09A7\u09B0\u09A8",
  members: "\u09B8\u09A6\u09B8\u09CD\u09AF",
  language: "\u09AD\u09BE\u09B7\u09BE",
  timezone: "\u099F\u09BE\u0987\u09AE\u099C\u09CB\u09A8",
  features: "\u09B8\u0995\u09CD\u09B0\u09BF\u09AF\u09BC \u09AB\u09BF\u099A\u09BE\u09B0",
  granted: "\u09AA\u09CD\u09B0\u09BE\u09AA\u09CD\u09A4",
  missing: "\u0985\u09A8\u09C1\u09AA\u09B8\u09CD\u09A5\u09BF\u09A4",
  fixes: "\u09AA\u09CD\u09B0\u09B8\u09CD\u09A4\u09BE\u09AC\u09BF\u09A4 \u09B8\u09AE\u09BE\u09A7\u09BE\u09A8",
  affected: "\u09AA\u09CD\u09B0\u09AD\u09BE\u09AC\u09BF\u09A4 \u09AB\u09BF\u099A\u09BE\u09B0",
  search_hint: "\u09A8\u09BE\u09AE\u09C7\u09B0 \u0985\u0982\u09B6 \u09A6\u09BF\u09AF\u09BC\u09C7 /communities \u09B2\u09BF\u0996\u09C1\u09A8, \u09AF\u09C7\u09AE\u09A8 /communities news.",
  no_match: "\u098F\u0987 \u09A8\u09BE\u09AE\u09C7 \u0995\u09CB\u09A8\u09CB \u0995\u09AE\u09BF\u0989\u09A8\u09BF\u099F\u09BF \u09A8\u09C7\u0987\u0964",
  config_title: "\u2699\uFE0F \u0995\u09A8\u09AB\u09BF\u0997\u09BE\u09B0\u09C7\u09B6\u09A8",
  save_favorite: "\u09AA\u09CD\u09B0\u09BF\u09AF\u09BC \u09A4\u09BE\u09B2\u09BF\u0995\u09BE \u09B9\u09BE\u09B2\u09A8\u09BE\u0997\u09BE\u09A6 \u09B9\u09AF\u09BC\u09C7\u099B\u09C7\u0964"
};
var AR = {
  ...EN,
  title: "\u{1F310} \u0645\u062C\u062A\u0645\u0639 \u0646\u064A\u0643\u0633\u0648\u0633",
  my_groups: "\u0645\u062C\u0645\u0648\u0639\u0627\u062A\u064A",
  my_channels: "\u0642\u0646\u0648\u0627\u062A\u064A",
  all: "\u0643\u0644 \u0627\u0644\u0645\u062C\u062A\u0645\u0639\u0627\u062A",
  connect_group: "\u0625\u0636\u0627\u0641\u0629 \u0645\u062C\u0645\u0648\u0639\u0629",
  connect_channel: "\u0625\u0636\u0627\u0641\u0629 \u0642\u0646\u0627\u0629",
  favorites: "\u0627\u0644\u0645\u0641\u0636\u0644\u0629",
  search: "\u0628\u062D\u062B \u0639\u0646 \u0645\u062C\u062A\u0645\u0639",
  attention: "\u062A\u062D\u062A\u0627\u062C \u0627\u0646\u062A\u0628\u0627\u0647\u064B\u0627",
  back: "\u2B05\uFE0F \u0631\u062C\u0648\u0639",
  empty: "\u0644\u0627 \u062A\u0648\u062C\u062F \u0645\u062C\u062A\u0645\u0639\u0627\u062A \u0628\u0639\u062F. \u0623\u0636\u0641 \u0627\u0644\u0628\u0648\u062A \u0625\u0644\u0649 \u0645\u062C\u0645\u0648\u0639\u0629 \u0623\u0648 \u0642\u0646\u0627\u0629.",
  page: "\u0635\u0641\u062D\u0629",
  details: "\u0627\u0644\u0645\u062C\u062A\u0645\u0639",
  doctor: "\u{1FA7A} \u0641\u062D\u0635 \u0627\u0644\u0635\u0644\u0627\u062D\u064A\u0627\u062A",
  refresh: "\u{1F504} \u062A\u062D\u062F\u064A\u062B \u0627\u0644\u0635\u0644\u0627\u062D\u064A\u0627\u062A",
  favorite: "\u2B50 \u0645\u0641\u0636\u0644\u0629",
  unfavorite: "\u2605 \u0625\u0632\u0627\u0644\u0629 \u0645\u0646 \u0627\u0644\u0645\u0641\u0636\u0644\u0629",
  denied: "\u0623\u0646\u062A \u0644\u0633\u062A \u0645\u0633\u0624\u0648\u0644\u064B\u0627 \u0641\u064A \u0647\u0630\u0627 \u0627\u0644\u0645\u062C\u062A\u0645\u0639.",
  status: "\u0627\u0644\u062D\u0627\u0644\u0629",
  type: "\u0627\u0644\u0646\u0648\u0639",
  members: "\u0627\u0644\u0623\u0639\u0636\u0627\u0621",
  language: "\u0627\u0644\u0644\u063A\u0629",
  timezone: "\u0627\u0644\u0645\u0646\u0637\u0642\u0629 \u0627\u0644\u0632\u0645\u0646\u064A\u0629",
  features: "\u0627\u0644\u0645\u064A\u0632\u0627\u062A \u0627\u0644\u0645\u0641\u0639\u0651\u0644\u0629",
  granted: "\u0627\u0644\u0645\u0645\u0646\u0648\u062D\u0629",
  missing: "\u0627\u0644\u0645\u0641\u0642\u0648\u062F\u0629",
  fixes: "\u0627\u0644\u0625\u0635\u0644\u0627\u062D\u0627\u062A \u0627\u0644\u0645\u0642\u062A\u0631\u062D\u0629",
  affected: "\u0627\u0644\u0645\u064A\u0632\u0627\u062A \u0627\u0644\u0645\u062A\u0623\u062B\u0631\u0629",
  search_hint: "\u0623\u0631\u0633\u0644 /communities \u0645\u062A\u0628\u0648\u0639\u064B\u0627 \u0628\u062C\u0632\u0621 \u0645\u0646 \u0627\u0644\u0627\u0633\u0645.",
  no_match: "\u0644\u0627 \u064A\u0648\u062C\u062F \u0645\u062C\u062A\u0645\u0639 \u0628\u0647\u0630\u0627 \u0627\u0644\u0627\u0633\u0645.",
  config_title: "\u2699\uFE0F \u0627\u0644\u0625\u0639\u062F\u0627\u062F\u0627\u062A",
  save_favorite: "\u062A\u0645 \u062A\u062D\u062F\u064A\u062B \u0627\u0644\u0645\u0641\u0636\u0644\u0629."
};
function labelsFor(lang) {
  if (lang === "bn") return BN;
  if (lang === "ar") return AR;
  return EN;
}
var PAGE_SIZE = 5;
var COMMUNITY_KINDS = ["all", "group", "channel", "fav", "attention"];
function parseKind(value) {
  const kind = String(value ?? "all");
  return COMMUNITY_KINDS.includes(kind) ? kind : "all";
}
function filterCommunities(rows, kind, term = "", favoriteIds = []) {
  const needle = term.trim().toLowerCase();
  const favorites = new Set(favoriteIds);
  return rows.filter((row) => {
    if (kind === "group" && row.chatType !== "group" && row.chatType !== "supergroup") return false;
    if (kind === "channel" && row.chatType !== "channel") return false;
    if (kind === "fav" && !favorites.has(row.chatId)) return false;
    if (kind === "attention" && row.permissionsOk !== false) return false;
    if (needle.length > 0 && !row.title.toLowerCase().includes(needle)) return false;
    return true;
  });
}
function pageOf(items, page, size = PAGE_SIZE) {
  const pages = Math.max(1, Math.ceil(items.length / size));
  const current = Math.min(Math.max(1, Math.floor(page) || 1), pages);
  return { slice: items.slice((current - 1) * size, current * size), page: current, pages };
}
function rightsFrom(api) {
  if (!api || typeof api !== "object") return null;
  const source = api;
  const read = (key) => typeof source[key] === "boolean" ? source[key] : void 0;
  return {
    status: typeof source.status === "string" ? source.status : void 0,
    can_send_messages: read("can_send_messages"),
    can_delete_messages: read("can_delete_messages"),
    can_restrict_members: read("can_restrict_members"),
    can_invite_users: read("can_invite_users"),
    can_pin_messages: read("can_pin_messages"),
    can_manage_topics: read("can_manage_topics"),
    can_post_messages: read("can_post_messages"),
    can_edit_messages: read("can_edit_messages")
  };
}
function typeLabel(chatType) {
  if (chatType === "channel") return "channel";
  if (chatType === "supergroup") return "supergroup";
  return chatType || "group";
}
function featuresOf(row) {
  return row.features.length > 0 ? row.features : ["none enabled"];
}
function escapeText(value) {
  return value.replace(/[<>&]/g, (c) => c === "<" ? "&lt;" : c === ">" ? "&gt;" : "&amp;");
}
function renderList(lang, rows, kind, page, favoriteIds = []) {
  const L = labelsFor(lang);
  const favorites = new Set(favoriteIds);
  const { slice, page: current, pages } = pageOf(rows, page);
  const lines = [`${L.title}`, ""];
  if (rows.length === 0) {
    lines.push(L.empty);
  } else {
    lines.push(`${L.page} ${current}/${pages}`);
    for (const row of slice) {
      const star = favorites.has(row.chatId) ? "\u2B50 " : "";
      const flag = row.permissionsOk === false ? " \u26A0\uFE0F" : "";
      lines.push(`\u2022 ${star}${escapeText(row.title)}${flag}`);
    }
  }
  const buttons = [];
  for (const row of slice) {
    buttons.push([{ text: `\u{1F4CB} ${row.title.slice(0, 40)}`, callback_data: `cm:o:${row.chatId}` }]);
  }
  const nav = [];
  if (current > 1) nav.push({ text: "\u25C0\uFE0F", callback_data: `cm:l:${kind}:${current - 1}` });
  if (current < pages) nav.push({ text: "\u25B6\uFE0F", callback_data: `cm:l:${kind}:${current + 1}` });
  if (nav.length > 0) buttons.push(nav);
  buttons.push([
    { text: L.my_groups, callback_data: "cm:l:group:1" },
    { text: L.my_channels, callback_data: "cm:l:channel:1" }
  ]);
  buttons.push([
    { text: L.favorites, callback_data: "cm:l:fav:1" },
    { text: L.attention, callback_data: "cm:l:attention:1" }
  ]);
  buttons.push([
    { text: L.connect_group, url: "https://t.me/ItzGCMbot?startgroup=true" },
    { text: L.connect_channel, url: "https://t.me/ItzGCMbot?startchannel=true" }
  ]);
  buttons.push([{ text: L.search, callback_data: "cm:search" }]);
  return { text: lines.join("\n"), buttons };
}
function renderCommunity(lang, row, report, favorite) {
  const L = labelsFor(lang);
  const lines = [
    `${L.details}: ${escapeText(row.title)}`,
    `\u{1F194} ${row.chatId}`,
    `${L.type}: ${typeLabel(row.chatType)}`,
    `${L.status}: ${row.status}`,
    `${L.members}: ${row.memberCount === null ? L.unknown : row.memberCount}`,
    `${L.language}: ${row.language}`,
    `${L.timezone}: Asia/Riyadh`,
    `${L.features}: ${featuresOf(row).join(", ")}`,
    `${L.doctor}: ${report ? doctorHeadline(report) : L.unknown}`
  ];
  if (report) {
    lines.push(`${L.granted}: ${report.granted.length > 0 ? report.granted.join(", ") : "none"}`);
    lines.push(`${L.missing}: ${report.missing.length > 0 ? report.missing.join(", ") : "none"}`);
  }
  const buttons = [
    [
      { text: L.doctor, callback_data: `cm:d:${row.chatId}` },
      { text: favorite ? L.unfavorite : L.favorite, callback_data: `cm:f:${row.chatId}` }
    ],
    [{ text: L.back, callback_data: "cm:l:all:1" }]
  ];
  return { text: lines.join("\n"), buttons };
}
function renderDoctor(lang, row, report) {
  const L = labelsFor(lang);
  const lines = [
    `${L.doctor}: ${escapeText(row.title)}`,
    "",
    `\u{1F916} ${report.botPresent ? "in community" : L.bot_not_member}`,
    `\u{1F6E1} ${report.botAdmin ? "bot is administrator" : L.not_admin}`,
    `\u{1F464} ${report.userAdmin ? "you are administrator" : L.denied}`,
    "",
    `${L.granted}: ${report.granted.length > 0 ? report.granted.join(", ") : "none"}`,
    `${L.missing}: ${report.missing.length > 0 ? report.missing.join(", ") : "none"}`
  ];
  if (report.affected.length > 0) {
    lines.push("", `${L.affected}:`);
    for (const item of report.affected) {
      lines.push(`\u2022 ${item.capability}: ${item.features.join(", ") || "none"}`);
    }
  }
  if (report.fixes.length > 0) {
    lines.push("", `${L.fixes}:`);
    for (const fix of report.fixes.slice(0, 6)) lines.push(`\u2022 ${fix}`);
  }
  return {
    text: lines.join("\n"),
    buttons: [
      [
        { text: L.refresh, callback_data: `cm:d:${row.chatId}` },
        { text: L.details, callback_data: `cm:o:${row.chatId}` }
      ],
      [{ text: L.back, callback_data: "cm:l:all:1" }]
    ]
  };
}
async function loadDirectory(deps) {
  const rows = [];
  try {
    const groups = await deps.groups.listGroups(50);
    for (const group of groups) {
      rows.push({
        chatId: group.chatId,
        title: group.title || String(group.chatId),
        chatType: group.chatType,
        status: group.status,
        memberCount: group.memberCount > 0 ? group.memberCount : null,
        permissionsOk: group.permissionsOk ?? null,
        language: group.language,
        configVersion: null,
        features: [
          group.antispamMode !== "off" ? "anti-spam" : "",
          group.filterMode !== "off" ? "filters" : "",
          group.moderationMode !== "off" ? "moderation" : "",
          group.welcomeEnabled ? "welcome" : ""
        ].filter(Boolean)
      });
    }
  } catch {
  }
  try {
    const channels = await deps.channels.list(50);
    for (const channel of channels) {
      rows.push({
        chatId: channel.chatId,
        title: channel.title || String(channel.chatId),
        chatType: "channel",
        status: channel.status,
        memberCount: null,
        permissionsOk: channel.permissionsOk ?? null,
        language: "en",
        configVersion: channel.configVersion ?? null,
        features: [
          channel.postMonitoring ? "post monitoring" : "",
          channel.featureEnabled ? "channel features" : ""
        ].filter(Boolean)
      });
    }
  } catch {
  }
  return rows;
}
function registerCommunityCommands(bot, deps) {
  const langOf = (ctx) => uiLang(ctx.from?.language_code);
  async function getRights(ctx, chatId, userId) {
    try {
      const member = await ctx.api.getChatMember(chatId, userId);
      return rightsFrom(member);
    } catch {
      return null;
    }
  }
  async function openDirectory(ctx, kind, term = "", page = 1, edit = false) {
    const lang = langOf(ctx);
    const userId = ctx.from?.id ?? 0;
    const [rows, favorites] = await Promise.all([
      loadDirectory(deps),
      deps.favorites.list(userId, 50)
    ]);
    const favoriteIds = favorites.map((f) => f.chat_id);
    const filtered = filterCommunities(rows, kind, term, favoriteIds);
    const view = renderList(lang, filtered, kind, page, favoriteIds);
    const extra = { reply_markup: { inline_keyboard: view.buttons } };
    if (edit && ctx.callbackQuery?.message) {
      try {
        await ctx.api.editMessageText(ctx.chat.id, ctx.callbackQuery.message.message_id, view.text, extra);
        return;
      } catch {
      }
    }
    await ctx.reply(view.text, extra);
  }
  async function openCommunity(ctx, chatId, edit) {
    const lang = langOf(ctx);
    const userId = ctx.from?.id ?? 0;
    const rows = await loadDirectory(deps);
    const row = rows.find((r) => r.chatId === chatId);
    if (!row) {
      await ctx.reply(labelsFor(lang).no_match);
      return;
    }
    const userRights = await getRights(ctx, chatId, userId);
    const userAdmin = String(userRights?.status ?? "") === "administrator" || String(userRights?.status ?? "") === "creator";
    if (!userAdmin) {
      await safeAudit(
        deps,
        buildEvent(deps, {
          actorId: userId,
          actorUsername: ctx.from?.username ?? null,
          chatId,
          chatType: row.chatType,
          action: "denied:community_panel",
          outcome: "denied",
          detail: "not a Telegram administrator"
        })
      );
      await ctx.reply(labelsFor(lang).denied);
      return;
    }
    await deps.communityAccess.grant({ chatId, userId, grantedBy: userId, source: "panel_open" });
    const botRights = await getRights(ctx, chatId, ctx.me.id);
    const report = evaluateDoctor({ chatType: row.chatType, bot: botRights, user: userRights });
    const favorite = await deps.favorites.isFavorite(userId, chatId);
    let liveCount = null;
    try {
      liveCount = await ctx.api.getChatMemberCount(chatId);
    } catch {
      liveCount = null;
    }
    const shown = { ...row, memberCount: liveCount ?? row.memberCount };
    const view = renderCommunity(lang, shown, report, favorite);
    const extra = { reply_markup: { inline_keyboard: view.buttons } };
    if (edit && ctx.callbackQuery?.message) {
      try {
        await ctx.api.editMessageText(ctx.chat.id, ctx.callbackQuery.message.message_id, view.text, extra);
        return;
      } catch {
      }
    }
    await ctx.reply(view.text, extra);
  }
  async function openDoctor(ctx, chatId, edit) {
    const lang = langOf(ctx);
    const userId = ctx.from?.id ?? 0;
    const rows = await loadDirectory(deps);
    const row = rows.find((r) => r.chatId === chatId);
    if (!row) {
      await ctx.reply(labelsFor(lang).no_match);
      return;
    }
    const userRights = await getRights(ctx, chatId, userId);
    const userAdmin = String(userRights?.status ?? "") === "administrator" || String(userRights?.status ?? "") === "creator";
    if (!userAdmin) {
      await safeAudit(
        deps,
        buildEvent(deps, {
          actorId: userId,
          actorUsername: ctx.from?.username ?? null,
          chatId,
          chatType: row.chatType,
          action: "denied:permission_doctor",
          outcome: "denied",
          detail: "not a Telegram administrator"
        })
      );
      await ctx.reply(labelsFor(lang).denied);
      return;
    }
    const botRights = await getRights(ctx, chatId, ctx.me.id);
    const report = evaluateDoctor({ chatType: row.chatType, bot: botRights, user: userRights });
    const view = renderDoctor(lang, row, report);
    const extra = { reply_markup: { inline_keyboard: view.buttons } };
    if (edit && ctx.callbackQuery?.message) {
      try {
        await ctx.api.editMessageText(ctx.chat.id, ctx.callbackQuery.message.message_id, view.text, extra);
        return;
      } catch {
      }
    }
    await ctx.reply(view.text, extra);
  }
  bot.command("communities", async (ctx) => {
    const term = (ctx.match ?? "").trim();
    if (isGroupType(ctx.chat?.type)) {
      await openCommunity(ctx, ctx.chat.id, false);
      return;
    }
    if (term.length > 0) {
      await openDirectory(ctx, "all", term, 1, false);
      return;
    }
    await openDirectory(ctx, "all", "", 1, false);
  });
  bot.command("config", async (ctx) => {
    const lang = langOf(ctx);
    if (isGroupType(ctx.chat?.type)) {
      await openCommunity(ctx, ctx.chat.id, false);
      return;
    }
    const rows = await loadDirectory(deps);
    const filtered = filterCommunities(rows, "all");
    const view = renderList(lang, filtered, "all", 1, []);
    await ctx.reply(`${labelsFor(lang).config_title}
${view.text}`, {
      reply_markup: { inline_keyboard: view.buttons }
    });
  });
  bot.command("permissions", async (ctx) => {
    if (isGroupType(ctx.chat?.type)) {
      await openDoctor(ctx, ctx.chat.id, false);
      return;
    }
    await ctx.reply(labelsFor(langOf(ctx)).group_only);
  });
  bot.callbackQuery(/^cm:/, async (ctx) => {
    await ctx.answerCallbackQuery().catch(() => void 0);
    const data = ctx.callbackQuery.data ?? "";
    const parts = data.split(":");
    const action = parts[1] ?? "";
    const userId = ctx.from.id;
    if (action === "l") {
      await openDirectory(ctx, parseKind(parts[2]), "", Number(parts[3] ?? 1), true);
      return;
    }
    if (action === "search") {
      await ctx.reply(labelsFor(langOf(ctx)).search_hint);
      return;
    }
    if (action === "o") {
      await openCommunity(ctx, Number(parts[2]), true);
      return;
    }
    if (action === "d") {
      await openDoctor(ctx, Number(parts[2]), true);
      return;
    }
    if (action === "f") {
      const chatId = Number(parts[2]);
      const rows = await loadDirectory(deps);
      const row = rows.find((r) => r.chatId === chatId);
      if (!row) {
        await ctx.reply(labelsFor(langOf(ctx)).no_match);
        return;
      }
      const state = await deps.favorites.toggle({
        userId,
        chatId,
        chatType: row.chatType,
        title: row.title
      });
      if (state === null) {
        await ctx.reply(labelsFor(langOf(ctx)).unknown);
        return;
      }
      await openCommunity(ctx, chatId, true);
      return;
    }
    await ctx.reply(labelsFor(langOf(ctx)).unknown);
  });
}
export {
  COMMUNITY_KINDS,
  filterCommunities,
  labelsFor,
  loadDirectory,
  pageOf,
  parseKind,
  registerCommunityCommands,
  renderCommunity,
  renderDoctor,
  renderList,
  rightsFrom,
  uiLang
};
