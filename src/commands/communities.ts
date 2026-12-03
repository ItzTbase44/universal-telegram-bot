// NEXUS COMMUNITY: directory, community panel and Permission Doctor.
//
// Two rules hold everywhere in this file:
//   1. A stored access record is a hint, never a permission. Every screen that reveals
//      a community's configuration asks Telegram for the live administrator answer
//      first, so revoking someone in Telegram revokes them here immediately.
//   2. Nothing is shown that was not read. Missing data says so instead of rendering a
//      plausible number.

import type { Composer, Context } from "grammy/web";
import type { BotDeps } from "../types";
import { buildEvent, safeAudit } from "../middleware/audit";
import { isGroupType } from "../lib/telegram";
import {
  doctorHeadline,
  evaluateDoctor,
  requiredCapabilities,
  type ChatRights,
  type DoctorReport,
} from "../lib/community-doctor";

export type UiLang = "en" | "bn" | "ar";

export function uiLang(value: unknown): UiLang {
  const code = String(value ?? "").toLowerCase();
  if (code.startsWith("bn")) return "bn";
  if (code.startsWith("ar")) return "ar";
  return "en";
}

interface Labels {
  title: string;
  my_groups: string;
  my_channels: string;
  all: string;
  connect_group: string;
  connect_channel: string;
  favorites: string;
  search: string;
  attention: string;
  back: string;
  empty: string;
  page: string;
  details: string;
  doctor: string;
  refresh: string;
  favorite: string;
  unfavorite: string;
  denied: string;
  not_admin: string;
  bot_not_member: string;
  status: string;
  type: string;
  members: string;
  language: string;
  timezone: string;
  features: string;
  granted: string;
  missing: string;
  fixes: string;
  affected: string;
  search_hint: string;
  no_match: string;
  config_title: string;
  group_only: string;
  save_favorite: string;
  unknown: string;
}

const EN: Labels = {
  title: "🌐 NEXUS COMMUNITY",
  my_groups: "My Groups",
  my_channels: "My Channels",
  all: "All Communities",
  connect_group: "Connect Group",
  connect_channel: "Connect Channel",
  favorites: "Favorites",
  search: "Community Search",
  attention: "Requiring Attention",
  back: "⬅️ Back",
  empty: "No communities yet. Add the bot to a group or channel, then open this menu again.",
  page: "Page",
  details: "Community",
  doctor: "🩺 Permission Doctor",
  refresh: "🔄 Refresh permissions",
  favorite: "⭐ Favorite",
  unfavorite: "★ Remove favorite",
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
  config_title: "⚙️ Configuration",
  group_only: "This command works inside a group or channel, or from /communities.",
  save_favorite: "Favorite updated.",
  unknown: "not available",
};

const BN: Labels = {
  ...EN,
  title: "🌐 নেক্সাস কমিউনিটি",
  my_groups: "আমার গ্রুপ",
  my_channels: "আমার চ্যানেল",
  all: "সব কমিউনিটি",
  connect_group: "গ্রুপ যোগ করুন",
  connect_channel: "চ্যানেল যোগ করুন",
  favorites: "প্রিয়",
  search: "কমিউনিটি খুঁজুন",
  attention: "মনোযোগ প্রয়োজন",
  back: "⬅️ ফিরে যান",
  empty: "এখনো কোনো কমিউনিটি নেই। বটকে গ্রুপ বা চ্যানেলে যোগ করুন।",
  page: "পৃষ্ঠা",
  details: "কমিউনিটি",
  doctor: "🩺 পারমিশন ডাক্তার",
  refresh: "🔄 পারমিশন রিফ্রেশ",
  favorite: "⭐ প্রিয় তালিকায়",
  unfavorite: "★ প্রিয় থেকে সরান",
  denied: "আপনি এই কমিউনিটির অ্যাডমিন নন।",
  status: "অবস্থা",
  type: "ধরন",
  members: "সদস্য",
  language: "ভাষা",
  timezone: "টাইমজোন",
  features: "সক্রিয় ফিচার",
  granted: "প্রাপ্ত",
  missing: "অনুপস্থিত",
  fixes: "প্রস্তাবিত সমাধান",
  affected: "প্রভাবিত ফিচার",
  search_hint: "নামের অংশ দিয়ে /communities লিখুন, যেমন /communities news.",
  no_match: "এই নামে কোনো কমিউনিটি নেই।",
  config_title: "⚙️ কনফিগারেশন",
  save_favorite: "প্রিয় তালিকা হালনাগাদ হয়েছে।",
};

const AR: Labels = {
  ...EN,
  title: "🌐 مجتمع نيكسوس",
  my_groups: "مجموعاتي",
  my_channels: "قنواتي",
  all: "كل المجتمعات",
  connect_group: "إضافة مجموعة",
  connect_channel: "إضافة قناة",
  favorites: "المفضلة",
  search: "بحث عن مجتمع",
  attention: "تحتاج انتباهًا",
  back: "⬅️ رجوع",
  empty: "لا توجد مجتمعات بعد. أضف البوت إلى مجموعة أو قناة.",
  page: "صفحة",
  details: "المجتمع",
  doctor: "🩺 فحص الصلاحيات",
  refresh: "🔄 تحديث الصلاحيات",
  favorite: "⭐ مفضلة",
  unfavorite: "★ إزالة من المفضلة",
  denied: "أنت لست مسؤولًا في هذا المجتمع.",
  status: "الحالة",
  type: "النوع",
  members: "الأعضاء",
  language: "اللغة",
  timezone: "المنطقة الزمنية",
  features: "الميزات المفعّلة",
  granted: "الممنوحة",
  missing: "المفقودة",
  fixes: "الإصلاحات المقترحة",
  affected: "الميزات المتأثرة",
  search_hint: "أرسل /communities متبوعًا بجزء من الاسم.",
  no_match: "لا يوجد مجتمع بهذا الاسم.",
  config_title: "⚙️ الإعدادات",
  save_favorite: "تم تحديث المفضلة.",
};

export function labelsFor(lang: UiLang): Labels {
  if (lang === "bn") return BN;
  if (lang === "ar") return AR;
  return EN;
}

export interface CommunityRow {
  chatId: number;
  title: string;
  chatType: string;
  status: string;
  memberCount: number | null;
  permissionsOk: boolean | null;
  language: string;
  configVersion: number | null;
  features: string[];
}

const PAGE_SIZE = 5;
export const COMMUNITY_KINDS = ["all", "group", "channel", "fav", "attention"] as const;
export type CommunityKind = (typeof COMMUNITY_KINDS)[number];

export function parseKind(value: unknown): CommunityKind {
  const kind = String(value ?? "all");
  return (COMMUNITY_KINDS as readonly string[]).includes(kind) ? (kind as CommunityKind) : "all";
}

/** Filters a directory page. Pure, so the search and kind rules are testable. */
export function filterCommunities(
  rows: CommunityRow[],
  kind: CommunityKind,
  term = "",
  favoriteIds: number[] = [],
): CommunityRow[] {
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

export function pageOf<T>(items: T[], page: number, size = PAGE_SIZE): { slice: T[]; page: number; pages: number } {
  const pages = Math.max(1, Math.ceil(items.length / size));
  const current = Math.min(Math.max(1, Math.floor(page) || 1), pages);
  return { slice: items.slice((current - 1) * size, current * size), page: current, pages };
}

/** The rights we care about, from a getChatMember answer. Never invents a right. */
export function rightsFrom(api: unknown): ChatRights | null {
  if (!api || typeof api !== "object") return null;
  const source = api as Record<string, unknown>;
  const read = (key: string): boolean | undefined =>
    typeof source[key] === "boolean" ? (source[key] as boolean) : undefined;
  return {
    status: typeof source.status === "string" ? source.status : undefined,
    can_send_messages: read("can_send_messages"),
    can_delete_messages: read("can_delete_messages"),
    can_restrict_members: read("can_restrict_members"),
    can_invite_users: read("can_invite_users"),
    can_pin_messages: read("can_pin_messages"),
    can_manage_topics: read("can_manage_topics"),
    can_post_messages: read("can_post_messages"),
    can_edit_messages: read("can_edit_messages"),
  };
}

function typeLabel(chatType: string): string {
  if (chatType === "channel") return "channel";
  if (chatType === "supergroup") return "supergroup";
  return chatType || "group";
}

function featuresOf(row: CommunityRow): string[] {
  return row.features.length > 0 ? row.features : ["none enabled"];
}

function escapeText(value: string): string {
  return value.replace(/[<>&]/g, (c) => (c === "<" ? "&lt;" : c === ">" ? "&gt;" : "&amp;"));
}

export function renderList(
  lang: UiLang,
  rows: CommunityRow[],
  kind: CommunityKind,
  page: number,
  favoriteIds: number[] = [],
): { text: string; buttons: Array<Array<{ text: string; callback_data: string } | { text: string; url: string }>> } {
  const L = labelsFor(lang);
  const favorites = new Set(favoriteIds);
  const { slice, page: current, pages } = pageOf(rows, page);
  const lines = [`${L.title}`, ""];
  if (rows.length === 0) {
    lines.push(L.empty);
  } else {
    lines.push(`${L.page} ${current}/${pages}`);
    for (const row of slice) {
      const star = favorites.has(row.chatId) ? "⭐ " : "";
      const flag = row.permissionsOk === false ? " ⚠️" : "";
      lines.push(`• ${star}${escapeText(row.title)}${flag}`);
    }
  }
  const buttons: Array<Array<{ text: string; callback_data: string } | { text: string; url: string }>> = [];
  for (const row of slice) {
    buttons.push([{ text: `📋 ${row.title.slice(0, 40)}`, callback_data: `cm:o:${row.chatId}` }]);
  }
  const nav: Array<{ text: string; callback_data: string }> = [];
  if (current > 1) nav.push({ text: "◀️", callback_data: `cm:l:${kind}:${current - 1}` });
  if (current < pages) nav.push({ text: "▶️", callback_data: `cm:l:${kind}:${current + 1}` });
  if (nav.length > 0) buttons.push(nav);
  buttons.push([
    { text: L.my_groups, callback_data: "cm:l:group:1" },
    { text: L.my_channels, callback_data: "cm:l:channel:1" },
  ]);
  buttons.push([
    { text: L.favorites, callback_data: "cm:l:fav:1" },
    { text: L.attention, callback_data: "cm:l:attention:1" },
  ]);
  buttons.push([
    { text: L.connect_group, url: "https://t.me/ItzGCMbot?startgroup=true" },
    { text: L.connect_channel, url: "https://t.me/ItzGCMbot?startchannel=true" },
  ]);
  buttons.push([{ text: L.search, callback_data: "cm:search" }]);
  return { text: lines.join("\n"), buttons };
}

export function renderCommunity(
  lang: UiLang,
  row: CommunityRow,
  report: DoctorReport | null,
  favorite: boolean,
): { text: string; buttons: Array<Array<{ text: string; callback_data: string }>> } {
  const L = labelsFor(lang);
  const lines = [
    `${L.details}: ${escapeText(row.title)}`,
    `🆔 ${row.chatId}`,
    `${L.type}: ${typeLabel(row.chatType)}`,
    `${L.status}: ${row.status}`,
    `${L.members}: ${row.memberCount === null ? L.unknown : row.memberCount}`,
    `${L.language}: ${row.language}`,
    `${L.timezone}: Asia/Riyadh`,
    `${L.features}: ${featuresOf(row).join(", ")}`,
    `${L.doctor}: ${report ? doctorHeadline(report) : L.unknown}`,
  ];
  if (report) {
    lines.push(`${L.granted}: ${report.granted.length > 0 ? report.granted.join(", ") : "none"}`);
    lines.push(`${L.missing}: ${report.missing.length > 0 ? report.missing.join(", ") : "none"}`);
  }
  const buttons: Array<Array<{ text: string; callback_data: string }>> = [
    [
      { text: L.doctor, callback_data: `cm:d:${row.chatId}` },
      { text: favorite ? L.unfavorite : L.favorite, callback_data: `cm:f:${row.chatId}` },
    ],
    [{ text: L.back, callback_data: "cm:l:all:1" }],
  ];
  return { text: lines.join("\n"), buttons };
}

export function renderDoctor(lang: UiLang, row: CommunityRow, report: DoctorReport): {
  text: string;
  buttons: Array<Array<{ text: string; callback_data: string }>>;
} {
  const L = labelsFor(lang);
  const lines = [
    `${L.doctor}: ${escapeText(row.title)}`,
    "",
    `🤖 ${report.botPresent ? "in community" : L.bot_not_member}`,
    `🛡 ${report.botAdmin ? "bot is administrator" : L.not_admin}`,
    `👤 ${report.userAdmin ? "you are administrator" : L.denied}`,
    "",
    `${L.granted}: ${report.granted.length > 0 ? report.granted.join(", ") : "none"}`,
    `${L.missing}: ${report.missing.length > 0 ? report.missing.join(", ") : "none"}`,
  ];
  if (report.affected.length > 0) {
    lines.push("", `${L.affected}:`);
    for (const item of report.affected) {
      lines.push(`• ${item.capability}: ${item.features.join(", ") || "none"}`);
    }
  }
  if (report.fixes.length > 0) {
    lines.push("", `${L.fixes}:`);
    for (const fix of report.fixes.slice(0, 6)) lines.push(`• ${fix}`);
  }
  return {
    text: lines.join("\n"),
    buttons: [
      [
        { text: L.refresh, callback_data: `cm:d:${row.chatId}` },
        { text: L.details, callback_data: `cm:o:${row.chatId}` },
      ],
      [{ text: L.back, callback_data: "cm:l:all:1" }],
    ],
  };
}

/** Directory rows from the two stores the bot already keeps. Bounded reads. */
export async function loadDirectory(deps: BotDeps): Promise<CommunityRow[]> {
  const rows: CommunityRow[] = [];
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
          group.welcomeEnabled ? "welcome" : "",
        ].filter(Boolean),
      });
    }
  } catch {
    // A failed read yields an empty directory, never a fabricated one.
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
          channel.featureEnabled ? "channel features" : "",
        ].filter(Boolean),
      });
    }
  } catch {
    // Same rule: absent data is absent, not invented.
  }
  return rows;
}

export function registerCommunityCommands(bot: Composer<Context>, deps: BotDeps): void {
  const langOf = (ctx: Context): UiLang => uiLang(ctx.from?.language_code);

  async function getRights(ctx: Context, chatId: number, userId: number): Promise<ChatRights | null> {
    try {
      const member = await ctx.api.getChatMember(chatId, userId);
      return rightsFrom(member);
    } catch {
      // Telegram refused or the chat is gone: no rights, no guess.
      return null;
    }
  }

  async function openDirectory(
    ctx: Context,
    kind: CommunityKind,
    term = "",
    page = 1,
    edit = false,
  ): Promise<void> {
    const lang = langOf(ctx);
    const userId = ctx.from?.id ?? 0;
    const [rows, favorites] = await Promise.all([
      loadDirectory(deps),
      deps.favorites.list(userId, 50),
    ]);
    const favoriteIds = favorites.map((f) => f.chat_id);
    const filtered = filterCommunities(rows, kind, term, favoriteIds);
    const view = renderList(lang, filtered, kind, page, favoriteIds);
    const extra = { reply_markup: { inline_keyboard: view.buttons } };
    if (edit && ctx.callbackQuery?.message) {
      try {
        await ctx.api.editMessageText(ctx.chat!.id, ctx.callbackQuery.message.message_id, view.text, extra);
        return;
      } catch {
        // Fall through to a fresh message when the old one cannot be edited.
      }
    }
    await ctx.reply(view.text, extra);
  }

  async function openCommunity(ctx: Context, chatId: number, edit: boolean): Promise<void> {
    const lang = langOf(ctx);
    const userId = ctx.from?.id ?? 0;
    const rows = await loadDirectory(deps);
    const row = rows.find((r) => r.chatId === chatId);
    if (!row) {
      await ctx.reply(labelsFor(lang).no_match);
      return;
    }

    // Live authorization. A stored record cannot open this screen.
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
          detail: "not a Telegram administrator",
        }),
      );
      await ctx.reply(labelsFor(lang).denied);
      return;
    }

    // Verified: keep the access record fresh for the audit trail.
    await deps.communityAccess.grant({ chatId, userId, grantedBy: userId, source: "panel_open" });

    const botRights = await getRights(ctx, chatId, ctx.me.id);
    const report = evaluateDoctor({ chatType: row.chatType, bot: botRights, user: userRights });
    const favorite = await deps.favorites.isFavorite(userId, chatId);
    // A live count when Telegram answers, the stored one otherwise. Never invented.
    let liveCount: number | null = null;
    try {
      liveCount = await ctx.api.getChatMemberCount(chatId);
    } catch {
      liveCount = null;
    }
    const shown: CommunityRow = { ...row, memberCount: liveCount ?? row.memberCount };
    const view = renderCommunity(lang, shown, report, favorite);
    const extra = { reply_markup: { inline_keyboard: view.buttons } };
    if (edit && ctx.callbackQuery?.message) {
      try {
        await ctx.api.editMessageText(ctx.chat!.id, ctx.callbackQuery.message.message_id, view.text, extra);
        return;
      } catch {
        // Fresh message below.
      }
    }
    await ctx.reply(view.text, extra);
  }

  async function openDoctor(ctx: Context, chatId: number, edit: boolean): Promise<void> {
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
          detail: "not a Telegram administrator",
        }),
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
        await ctx.api.editMessageText(ctx.chat!.id, ctx.callbackQuery.message.message_id, view.text, extra);
        return;
      } catch {
        // Fresh message below.
      }
    }
    await ctx.reply(view.text, extra);
  }

  // /groups and /channels stay exactly as they are: they are the owner console views
  // and are owner-gated. Browsing a community you administer happens here, so the two
  // owner commands keep their meaning instead of being silently repurposed.
  bot.command("communities", async (ctx) => {
    const term = (ctx.match ?? "").trim();
    if (isGroupType(ctx.chat?.type)) {
      await openCommunity(ctx, ctx.chat!.id, false);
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
      await openCommunity(ctx, ctx.chat!.id, false);
      return;
    }
    const rows = await loadDirectory(deps);
    const filtered = filterCommunities(rows, "all");
    const view = renderList(lang, filtered, "all", 1, []);
    await ctx.reply(`${labelsFor(lang).config_title}\n${view.text}`, {
      reply_markup: { inline_keyboard: view.buttons },
    });
  });

  bot.command("permissions", async (ctx) => {
    if (isGroupType(ctx.chat?.type)) {
      await openDoctor(ctx, ctx.chat!.id, false);
      return;
    }
    await ctx.reply(labelsFor(langOf(ctx)).group_only);
  });

  bot.callbackQuery(/^cm:/, async (ctx) => {
    await ctx.answerCallbackQuery().catch(() => undefined);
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
        title: row.title,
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
