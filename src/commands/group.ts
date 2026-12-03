import type { Composer, Context } from "grammy/web";
import { isGroupType } from "../lib/telegram";
import { GRANTABLE_ROLES, isGrantable } from "../lib/adminroles";
import { collectStats, formatCount } from "../lib/groupstats";
import { LANGUAGES, modeLabel, parseLang, t, type Lang } from "../lib/i18n";
import { authorizeCallback } from "../lib/callbackauth";
import { parseRole, ROLE_LABELS } from "../lib/permissions";
import { denyIfNotGroupStaff, escapeHtml } from "../ui/guard";
import type { BotDeps } from "../types";

type LooseApi = {
  getChat: (chatId: number) => Promise<Record<string, unknown>>;
  getChatMemberCount: (chatId: number) => Promise<number>;
  getChatAdministrators: (chatId: number) => Promise<Array<Record<string, unknown>>>;
  getChatMember: (chatId: number, userId: number) => Promise<Record<string, unknown>>;
};

function api(ctx: Context): LooseApi {
  return ctx.api as unknown as LooseApi;
}

function onOff(value: boolean): string {
  return value ? "on" : "off";
}

/** Fresh Telegram read. Returns null when Telegram cannot answer, never a guess. */
async function liveInfo(ctx: Context): Promise<{ title: string; description: string; type: string; members: number } | null> {
  try {
    const chat = await api(ctx).getChat(ctx.chat!.id);
    let members = 0;
    try {
      members = await api(ctx).getChatMemberCount(ctx.chat!.id);
    } catch {
      members = 0;
    }
    return {
      title: String(chat.title ?? ""),
      description: String(chat.description ?? ""),
      type: String(chat.type ?? ""),
      members,
    };
  } catch {
    return null;
  }
}

async function requireGroup(ctx: Context, deps: BotDeps, label: string) {
  if (!isGroupType(ctx.chat?.type)) {
    await ctx.reply(`Run ${label} inside a group.`);
    return null;
  }
  if (await denyIfNotGroupStaff(deps, ctx, label)) return null;
  const group = await deps.groups.getGroup(ctx.chat!.id, "enforce");
  if (!group) {
    await ctx.reply("This group is not registered with IT'z GCM yet. Run /register first.");
    return null;
  }
  return group;
}

export function registerGroupCommands(bot: Composer<Context>, deps: BotDeps): void {
  bot.command("groupinfo", async (ctx) => {
    const group = await requireGroup(ctx, deps, "/groupinfo");
    if (!group) return;
    const lang = parseLang(group.language);
    const live = await liveInfo(ctx);

    await ctx.reply(
      [
        `ℹ️ <b>${escapeHtml(t(lang, "group_info"))}</b>`,
        "",
        `<b>ID</b> <code>${ctx.chat!.id}</code>`,
        `<b>Title</b> ${escapeHtml(live?.title || group.title || "unknown")}`,
        `<b>Type</b> ${escapeHtml(live?.type || group.chatType || "unknown")}`,
        `<b>${escapeHtml(t(lang, "status"))}</b> ${escapeHtml(group.status)}`,
        `<b>${escapeHtml(t(lang, "members"))}</b> ${
          live ? String(live.members) : group.memberCount > 0 ? `${group.memberCount} (stored)` : escapeHtml(t(lang, "unavailable"))
        }`,
        `<b>${escapeHtml(t(lang, "description"))}</b> ${escapeHtml(live?.description || group.description || t(lang, "none"))}`,
        "",
        `<b>${escapeHtml(t(lang, "registered"))}</b> ${escapeHtml(group.registeredAt || "unknown")}`,
        `<b>${escapeHtml(t(lang, "config_version"))}</b> ${group.configVersion}`,
        `<b>${escapeHtml(t(lang, "language"))}</b> ${escapeHtml(lang)}`,
        "",
        `<i>Telegram values are read live. Storage values are shown only when Telegram cannot answer.</i>`,
      ].join("\n"),
      { parse_mode: "HTML" },
    );
  });

  bot.command("admins", async (ctx) => {
    const group = await requireGroup(ctx, deps, "/admins");
    if (!group) return;
    const lang = group.language;

    let telegramAdmins: Array<Record<string, unknown>> = [];
    let verified = true;
    try {
      telegramAdmins = await api(ctx).getChatAdministrators(ctx.chat!.id);
    } catch {
      verified = false;
    }

    const stored = await deps.adminRoles.list(ctx.chat!.id);
    const lines = [`👑 <b>${escapeHtml(t(lang, "admins"))}</b>`, ""];

    if (!verified) {
      lines.push(`<i>${escapeHtml(t(lang, "unverified"))}: Telegram did not return the administrator list.</i>`, "");
    } else {
      lines.push(`<b>${escapeHtml(t(lang, "telegram_admins"))}</b>`);
      for (const entry of telegramAdmins.slice(0, 20)) {
        const user = (entry.user ?? {}) as Record<string, unknown>;
        const id = Number(user.id ?? 0);
        const name = String(user.first_name ?? user.username ?? "unknown");
        const status = String(entry.status ?? "");
        const isOwner = deps.config.ownerIds.includes(id);
        lines.push(
          `· <code>${id}</code> ${escapeHtml(name)}${status === "creator" ? " · creator" : ""}${isOwner ? ` · <i>${escapeHtml(t(lang, "owner_protected"))}</i>` : ""}`,
        );
      }
      if (telegramAdmins.length > 20) lines.push(`<i>Showing 20 of ${telegramAdmins.length}.</i>`);
    }

    lines.push("", `<b>${escapeHtml(t(lang, "custom_roles"))}</b>`);
    if (stored.length === 0) {
      lines.push(`<i>${escapeHtml(t(lang, "none"))}</i>`);
    } else {
      for (const row of stored.slice(0, 20)) {
        lines.push(`· <code>${row.userId}</code> ${escapeHtml(ROLE_LABELS[row.role] ?? row.role)}`);
      }
    }

    lines.push(
      "",
      `<b>${escapeHtml(t(lang, "bot_permissions"))}</b> ${group.permissionsOk ? "ok" : "missing"}`,
      `<i>${escapeHtml(group.permissionsDetail || "not checked")}</i>`,
      "",
      "/admins add &lt;id&gt; &lt;role&gt; · /admins remove &lt;id&gt; · /admins refresh",
      `<i>Roles: ${GRANTABLE_ROLES.join(", ")}</i>`,
    );
    await ctx.reply(lines.join("\n"), { parse_mode: "HTML" });
  });

  bot.command("settings", async (ctx) => {
    const group = await requireGroup(ctx, deps, "/settings");
    if (!group) return;
    const lang = group.language;

    const parts = (ctx.match ?? "").toString().trim().split(/\s+/).filter((p) => p.length > 0);
    const verb = (parts[0] ?? "").toLowerCase();
    const value = (parts[1] ?? "").toLowerCase();

    if (verb === "enable" || verb === "disable") {
      const status = verb === "enable" ? "active" : "disabled";
      const updated = await deps.groups.patchConfig(ctx.chat!.id, { status }, ctx.from!.id);
      if (!updated) {
        await ctx.reply("Could not save that: storage unavailable. Nothing was changed.");
        return;
      }
      void deps.moderationAudit({
        chatId: ctx.chat!.id, actorId: ctx.from!.id, targetId: null,
        action: "group.status", outcome: "allowed", dryRun: true, reason: status,
      });
      await ctx.reply(
        verb === "enable"
          ? "✅ Group enabled. Features run again."
          : "✅ Group disabled. All automated features stop for this group.",
      );
      return;
    }

    if (verb === "notify") {
      if (value !== "on" && value !== "off") {
        await ctx.reply("Use /settings notify on|off.");
        return;
      }
      const updated = await deps.groups.patchConfig(
        ctx.chat!.id, { notifications_enabled: value === "on" }, ctx.from!.id,
      );
      if (!updated) {
        await ctx.reply("Could not save that: storage unavailable. Nothing was changed.");
        return;
      }
      await ctx.reply(`✅ Notifications are now <b>${value}</b>.`, { parse_mode: "HTML" });
      return;
    }

    if (verb === "reset") {
      if (value !== "confirm") {
        await ctx.reply(
          "This resets every feature setting in this group to its default.\nRun /settings reset confirm to proceed.",
        );
        return;
      }
      const updated = await deps.groups.patchConfig(ctx.chat!.id, {
        antispam_mode: "off", filter_mode: "dry", moderation_mode: "off",
        enforcement_enabled: false, welcome_enabled: false, goodbye_enabled: false,
        welcome_cleanup: false, welcome_rules_button: false,
        link_policy: "allow", block_invites: false, block_contacts: false,
        block_forwards: false, block_stickers: false, block_gifs: false,
        block_documents: false, block_photos: false, block_videos: false,
        notifications_enabled: true,
      }, ctx.from!.id);
      if (!updated) {
        await ctx.reply("Could not reset: storage unavailable. Nothing was changed.");
        return;
      }
      void deps.moderationAudit({
        chatId: ctx.chat!.id, actorId: ctx.from!.id, targetId: null,
        action: "group.reset", outcome: "allowed", dryRun: true, reason: "feature defaults restored",
      });
      await ctx.reply("✅ Feature settings reset to defaults. Enforcement is off and filtering is dry.");
      return;
    }

    await ctx.reply(
      [
        `⚙️ <b>${escapeHtml(t(lang, "settings"))}</b>`,
        "",
        `<b>${escapeHtml(t(lang, "status"))}</b> ${escapeHtml(group.status)}`,
        `<b>${escapeHtml(t(lang, "language"))}</b> ${escapeHtml(lang)}`,
        `<b>${escapeHtml(t(lang, "members"))}</b> ${group.memberCount || "not recorded"}`,
        "",
        `<b>${escapeHtml(t(lang, "features"))}</b>`,
        `Anti-spam: ${escapeHtml(modeLabel(lang, group.antispamMode))}`,
        `Filters: ${escapeHtml(modeLabel(lang, group.filterMode))}`,
        `Moderation: ${escapeHtml(modeLabel(lang, group.moderationMode))} · opt-in ${onOff(group.enforcementEnabled)}`,
        `Welcome: ${onOff(group.welcomeEnabled)} · Goodbye: ${onOff(group.goodbyeEnabled)}`,
        `Links: ${escapeHtml(group.linkPolicy)} · Invites: ${onOff(group.blockInvites)}`,
        `Notifications: ${onOff(group.notificationsEnabled)}`,
        `Appeals: ${onOff(group.appealsEnabled)} · Warn action: ${escapeHtml(group.warnAction)}`,
        "",
        "<b>Commands</b>",
        "/settings enable|disable · /settings notify on|off",
        "/settings reset confirm",
        "/welcome · /goodbye · /setrules · /antispam · /filters · /moderation",
        "/setlang en|bn · /groupstats",
      ].join("\n"),
      { parse_mode: "HTML" },
    );
  });

  bot.command("groupstats", async (ctx) => {
    const group = await requireGroup(ctx, deps, "/groupstats");
    if (!group) return;
    const lang = group.language;

    const stats = await collectStats(deps.statsClients, ctx.chat!.id);
    const recent = await deps.moderationLog.recent(ctx.chat!.id, 5);
    const lines = [
      `📊 <b>${escapeHtml(t(lang, "stats"))}</b>`,
      "",
      `<b>${escapeHtml(t(lang, "moderation"))}</b> ${formatCount(lang, stats.moderation)}`,
      `<b>${escapeHtml(t(lang, "warnings"))}</b> ${formatCount(lang, stats.warnings)}`,
      `<b>${escapeHtml(t(lang, "filters"))}</b> ${formatCount(lang, stats.filters)}`,
      `<b>${escapeHtml(t(lang, "welcome"))}</b> ${formatCount(lang, stats.welcome)}`,
      "",
      `<b>${escapeHtml(t(lang, "recent_actions"))}</b>`,
    ];
    if (recent.length === 0) {
      lines.push(`<i>${escapeHtml(t(lang, "none"))}</i>`);
    } else {
      for (const event of recent) {
        const at = event.at ? event.at.replace("T", " ").slice(0, 16) : "unknown";
        lines.push(`· <code>${escapeHtml(at)}</code> ${escapeHtml(event.action)} → <code>${event.targetId}</code> ${escapeHtml(event.outcome)}`);
      }
    }
    lines.push(
      "",
      stats.allExact
        ? "<i>Counts are exact: every read completed.</i>"
        : `<i>${escapeHtml(t(lang, "unverified"))}: a count hit its read limit, so it is a floor, not a total.</i>`,
      "<i>Message volume is not reported: no reliable source exists for it.</i>",
    );
    await ctx.reply(lines.join("\n"), { parse_mode: "HTML" });
  });

  bot.command("setlang", async (ctx) => {
    const group = await requireGroup(ctx, deps, "/setlang");
    if (!group) return;
    const value = (ctx.match ?? "").toString().trim().toLowerCase();
    if (!LANGUAGES.includes(value as Lang)) {
      await ctx.reply(`Use /setlang ${LANGUAGES.join("|")}.`);
      return;
    }
    const updated = await deps.groups.patchConfig(ctx.chat!.id, { language: value }, ctx.from!.id);
    if (!updated) {
      await ctx.reply("Could not save that: storage unavailable. Nothing was changed.");
      return;
    }
    void deps.moderationAudit({
      chatId: ctx.chat!.id, actorId: ctx.from!.id, targetId: null,
      action: "group.language", outcome: "allowed", dryRun: true, reason: value,
    });
    await ctx.reply(
      `✅ Language set to <b>${escapeHtml(value)}</b>.\n<i>Applies to the group manager screens. Other commands stay in English for now.</i>`,
      { parse_mode: "HTML" },
    );
  });

  // Toggle buttons on the settings screen. The chat id is carried in the callback and
  // must match the current chat, so a button forged for another group is refused.
  bot.callbackQuery(/^g:tog:(-?\d+):(status|notify)$/, async (ctx) => {
    const match = ctx.match as RegExpMatchArray;
    const chatId = Number(match[1]);
    const key = match[2];

    if (!Number.isFinite(chatId)) {
      await ctx.answerCallbackQuery({ text: "Malformed button." });
      return;
    }

    // One shared, testable decision. A forged or reused button is refused here.
    let actorStatus: string | null = null;
    try {
      const member = await api(ctx).getChatMember(chatId, ctx.from.id);
      actorStatus = String(member.status ?? "");
    } catch {
      actorStatus = null;
    }

    const group = await deps.groups.getGroup(chatId, "enforce");
    const decision = authorizeCallback({
      callbackChatId: Number.isFinite(chatId) ? chatId : null,
      currentChatId: ctx.chat?.id ?? null,
      actorId: ctx.from.id,
      ownerIds: deps.config.ownerIds,
      actorStatus,
      groupRegistered: group !== null && group.status !== "unregistered",
    });
    if (!decision.allowed) {
      await ctx.answerCallbackQuery({ text: decision.reason });
      return;
    }
    // Unreachable while the decision above denies an unregistered group, but explicit
    // so the compiler and a future reader both see the guarantee.
    if (!group) {
      await ctx.answerCallbackQuery({ text: "This group is not registered." });
      return;
    }

    const patch = key === "status"
      ? { status: group.status === "active" ? "disabled" : "active" }
      : { notifications_enabled: !group.notificationsEnabled };

    const updated = await deps.groups.patchConfig(chatId, patch, ctx.from.id);
    if (!updated) {
      await ctx.answerCallbackQuery({ text: "Storage unavailable. Nothing changed." });
      return;
    }
    void deps.moderationAudit({
      chatId, actorId: ctx.from.id, targetId: null,
      action: `group.toggle.${key}`, outcome: "allowed", dryRun: true,
      reason: JSON.stringify(patch).slice(0, 120),
    });
    await ctx.answerCallbackQuery({ text: "Saved." });
  });
}
