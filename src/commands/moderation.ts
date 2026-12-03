import type { Composer, Context } from "grammy/web";
import { isGroupType } from "../lib/telegram";
import { humanDuration, parseDuration } from "../modules/moderation/duration";
import { executeModeration, sweepExpired, type ModerationApi, type ModerationResult } from "../modules/moderation/executor";
import type { ModerationAction } from "../modules/moderation/plan";
import { denyIfNotGroupStaff, denyIfNotOwner, escapeHtml } from "../ui/guard";
import type { BotDeps } from "../types";

const MUTE_DENY = {
  can_send_messages: false, can_send_audios: false, can_send_documents: false,
  can_send_photos: false, can_send_videos: false, can_send_video_notes: false,
  can_send_voice_notes: false, can_send_polls: false, can_send_other_messages: false,
  can_add_web_page_previews: false, can_change_info: false, can_invite_users: false,
  can_pin_messages: false,
};

const MUTE_ALLOW = {
  can_send_messages: true, can_send_audios: true, can_send_documents: true,
  can_send_photos: true, can_send_videos: true, can_send_video_notes: true,
  can_send_voice_notes: true, can_send_polls: true, can_send_other_messages: true,
  can_add_web_page_previews: true, can_invite_users: true,
};

type LooseApi = {
  getChatMember: (chatId: number, userId: number) => Promise<Record<string, unknown>>;
  banChatMember: (chatId: number, userId: number, other?: Record<string, unknown>) => Promise<unknown>;
  unbanChatMember: (chatId: number, userId: number, other?: Record<string, unknown>) => Promise<unknown>;
  restrictChatMember: (chatId: number, userId: number, permissions: Record<string, unknown>, other?: Record<string, unknown>) => Promise<unknown>;
  deleteMessage: (chatId: number, messageId: number) => Promise<unknown>;
};

/** Adapts grammY's API to the narrow surface moderation needs. */
export function moderationApi(ctx: Context): ModerationApi {
  const api = ctx.api as unknown as LooseApi;
  return {
    getChatMember: async (chatId, userId) => {
      const member = await api.getChatMember(chatId, userId);
      const user = member.user as Record<string, unknown> | undefined;
      return {
        status: String(member.status ?? "unknown"),
        isBot: user?.is_bot === true,
        canRestrict: member.can_restrict_members === true,
        canDelete: member.can_delete_messages === true,
      };
    },
    banChatMember: (chatId, userId, until) =>
      api.banChatMember(chatId, userId, until > 0 ? { until_date: until } : undefined),
    unbanChatMember: (chatId, userId) => api.unbanChatMember(chatId, userId, { only_if_banned: true }),
    restrictChatMember: (chatId, userId, until) =>
      until > 0
        ? api.restrictChatMember(chatId, userId, MUTE_DENY, { until_date: until })
        : api.restrictChatMember(chatId, userId, MUTE_ALLOW),
    deleteMessage: (chatId, messageId) => api.deleteMessage(chatId, messageId),
  };
}

interface ParsedTarget {
  userId: number;
  durationMinutes: number;
  reason: string;
  messageId: number | null;
}

/** Reply target wins, then an explicit id. Remaining words are duration and reason. */
function parseTarget(ctx: Context, defaultMinutes: number): ParsedTarget | null {
  const message = ctx.message;
  const replied = message?.reply_to_message?.from;
  const text = (ctx.match ?? "").toString().trim();
  const parts = text.split(/\s+/).filter((part) => part.length > 0);

  let userId: number | null = null;
  if (replied && replied.is_bot !== true) {
    userId = replied.id;
  } else {
    const first = Number.parseInt(parts[0] ?? "", 10);
    if (Number.isSafeInteger(first) && first > 0) {
      userId = first;
      parts.shift();
    }
  }
  if (userId === null) return null;

  let durationMinutes = defaultMinutes;
  if (parts.length > 0) {
    const parsed = parseDuration(parts[0] ?? "");
    if (parsed !== null) {
      durationMinutes = parsed;
      parts.shift();
    }
  }

  return {
    userId,
    durationMinutes,
    reason: parts.join(" ").trim() || "no reason given",
    messageId: message?.message_id ?? null,
  };
}

function replyFor(result: ModerationResult, action: ModerationAction, targetId: number, minutes: number): string {
  const label = escapeHtml(action);
  if (result.outcome === "duplicate") {
    return "ℹ️ That action was already carried out for this update. Nothing was repeated.";
  }
  if (result.outcome === "denied") {
    return `⛔ <b>Not executed.</b>\n<i>${escapeHtml(result.reason)}</i>`;
  }
  if (result.outcome === "dry") {
    return [
      "🧪 <b>Dry run</b>",
      "",
      `Would ${label} <code>${targetId}</code> for ${escapeHtml(humanDuration(minutes))}.`,
      "<i>Nothing was sent to Telegram. Enforcement is not active for this group.</i>",
    ].join("\n");
  }
  if (result.outcome === "error") {
    return `⚠️ <b>Telegram rejected the action.</b>\n<i>${escapeHtml(result.reason)}</i>\nNothing was recorded as done.`;
  }
  return `✅ <b>${label}</b> applied to <code>${targetId}</code> for ${escapeHtml(humanDuration(minutes))}.`;
}

export function registerModerationCommands(bot: Composer<Context>, deps: BotDeps): void {
  const runAction = (action: ModerationAction, defaultMinutes: number) => async (ctx: Context): Promise<void> => {
    if (!isGroupType(ctx.chat?.type)) {
      await ctx.reply(`Run /${action} inside a group.`);
      return;
    }
    if (await denyIfNotGroupStaff(deps, ctx, `/${action}`)) return;

    const group = await deps.groups.getGroup(ctx.chat!.id, "enforce");
    if (!group) {
      await ctx.reply("This group is not registered with IT'z GCM yet. Run /register first.");
      return;
    }
    const target = parseTarget(ctx, defaultMinutes);
    if (!target) {
      await ctx.reply(`Reply to the member, or use /${action} <user_id> [duration] [reason].`);
      return;
    }

    const result = await executeModeration(
      moderationApi(ctx),
      {
        journal: deps.journal,
        groups: deps.groups,
        restrictions: deps.restrictions,
        moderationLog: deps.moderationLog,
        ownerIds: deps.config.ownerIds,
        log: deps.log,
      },
      {
        chatId: ctx.chat!.id,
        botId: ctx.me.id,
        actorId: ctx.from!.id,
        targetId: target.userId,
        action,
        durationMinutes: target.durationMinutes,
        reason: target.reason,
        updateId: ctx.update.update_id,
        messageId: target.messageId,
        force: false,
      },
    );

    await ctx.reply(replyFor(result, action, target.userId, target.durationMinutes), { parse_mode: "HTML" });
  };

  bot.command("mute", runAction("mute", 60));
  bot.command("unmute", runAction("unmute", 0));
  bot.command("kick", runAction("kick", 0));
  bot.command("ban", runAction("ban", 0));
  bot.command("unban", runAction("unban", 0));

  bot.command("moderation", async (ctx) => {
    if (!isGroupType(ctx.chat?.type)) {
      await ctx.reply("Run /moderation inside a group.");
      return;
    }
    if (await denyIfNotGroupStaff(deps, ctx, "/moderation")) return;
    const group = await deps.groups.getGroup(ctx.chat!.id, "enforce");
    if (!group) {
      await ctx.reply("This group is not registered with IT'z GCM yet. Run /register first.");
      return;
    }

    const parts = (ctx.match ?? "").toString().trim().split(/\s+/).filter((p) => p.length > 0);
    const verb = (parts[0] ?? "").toLowerCase();
    const value = (parts[1] ?? "").toLowerCase();

    if (verb === "mode") {
      if (value !== "off" && value !== "dry" && value !== "active") {
        await ctx.reply("Use /moderation mode off, dry or active.");
        return;
      }
      const updated = await deps.groups.updateModerationConfig(ctx.chat!.id, { moderation_mode: value }, ctx.from!.id);
      if (!updated) {
        await ctx.reply("Could not save that: storage unavailable. Nothing was changed.");
        return;
      }
      void deps.moderationAudit({
        chatId: ctx.chat!.id, actorId: ctx.from!.id, targetId: null,
        action: "moderation.mode", outcome: "allowed", dryRun: true, reason: `mode=${value}`,
      });
      await ctx.reply(
        [
          `✅ Moderation mode is now <b>${escapeHtml(value)}</b>.`,
          "",
          value === "active" && !group.enforcementEnabled
            ? "<i>Enforcement is still off. Run /moderation enable to opt this group in.</i>"
            : "<i>Active mode still requires the explicit opt-in before any action runs.</i>",
        ].join("\n"),
        { parse_mode: "HTML" },
      );
      return;
    }

    if (verb === "enable" || verb === "disable") {
      if (verb === "enable" && !group.permissionsOk) {
        void deps.moderationAudit({
          chatId: ctx.chat!.id, actorId: ctx.from!.id, targetId: null,
          action: "moderation.enable", outcome: "denied", dryRun: true,
          reason: group.permissionsDetail || "bot permissions missing",
        });
        await ctx.reply(
          `⛔ Cannot enable enforcement: ${escapeHtml(group.permissionsDetail || "the bot is missing required permissions")}.\nNothing was changed.`,
        );
        return;
      }
      const updated = await deps.groups.updateModerationConfig(
        ctx.chat!.id, { enforcement_enabled: verb === "enable" }, ctx.from!.id,
      );
      if (!updated) {
        await ctx.reply("Could not save that: storage unavailable. Nothing was changed.");
        return;
      }
      void deps.moderationAudit({
        chatId: ctx.chat!.id, actorId: ctx.from!.id, targetId: null,
        action: "moderation.enable", outcome: "allowed", dryRun: true, reason: verb,
      });
      await ctx.reply(
        verb === "enable"
          ? "✅ Enforcement opted in for this group.\n<i>Actions only run while the mode is active.</i>"
          : "✅ Enforcement opted out. This group will not moderate anyone.",
        { parse_mode: "HTML" },
      );
      return;
    }

    if (verb === "warnaction") {
      if (!["none", "mute", "kick", "ban"].includes(value)) {
        await ctx.reply("Use /moderation warnaction none, mute, kick or ban.");
        return;
      }
      const updated = await deps.groups.updateModerationConfig(ctx.chat!.id, { warn_action: value }, ctx.from!.id);
      if (!updated) {
        await ctx.reply("Could not save that: storage unavailable. Nothing was changed.");
        return;
      }
      await ctx.reply(`✅ Reaching the warning limit will now <b>${escapeHtml(value)}</b>.`, { parse_mode: "HTML" });
      return;
    }

    if (verb === "sweep") {
      if (await denyIfNotOwner(deps, ctx, "/moderation sweep")) return;
      const result = await sweepExpired(moderationApi(ctx), {
        groups: deps.groups, restrictions: deps.restrictions,
        moderationLog: deps.moderationLog, ownerIds: deps.config.ownerIds, log: deps.log,
      });
      await ctx.reply(`Sweep finished. Lifted ${result.lifted}, failed ${result.failed}.`);
      return;
    }

    await ctx.reply(
      [
        "🛡 <b>Moderation</b>",
        "",
        `Mode: <b>${escapeHtml(group.moderationMode)}</b>`,
        `Enforcement opt-in: <b>${group.enforcementEnabled ? "yes" : "no"}</b>`,
        `Bot permissions: <b>${group.permissionsOk ? "ok" : "missing"}</b>`,
        `<i>${escapeHtml(group.permissionsDetail || "not checked")}</i>`,
        `Warning limit: ${group.warnLimit} · then <b>${escapeHtml(group.warnAction)}</b>`,
        `Default mute: ${escapeHtml(humanDuration(group.muteDefaultMinutes))}`,
        `Appeals: ${group.appealsEnabled ? "on" : "off"}`,
        "",
        "<b>Commands</b>",
        "/mute /unmute /kick /ban /unban — reply or give an id",
        "/moderation mode off|dry|active",
        "/moderation enable · /moderation disable",
        "/moderation warnaction none|mute|kick|ban",
        "/history · /appeals",
        "",
        "<i>Both the mode and the opt-in are required. Nothing runs otherwise.</i>",
      ].join("\n"),
      { parse_mode: "HTML" },
    );
  });

  bot.command("history", async (ctx) => {
    if (!isGroupType(ctx.chat?.type)) {
      await ctx.reply("Run /history inside a group.");
      return;
    }
    if (await denyIfNotGroupStaff(deps, ctx, "/history")) return;
    const events = await deps.moderationLog.recent(ctx.chat!.id, 10);
    if (events.length === 0) {
      await ctx.reply("No moderation events recorded for this group yet.");
      return;
    }
    const lines = ["📜 <b>Moderation history</b>", ""];
    for (const event of events) {
      const at = event.at ? event.at.replace("T", " ").slice(0, 16) : "unknown";
      lines.push(
        `<code>${escapeHtml(at)}</code> · ${escapeHtml(event.action)} · <code>${event.targetId}</code> · ${escapeHtml(event.outcome)}`,
      );
    }
    await ctx.reply(lines.join("\n"), { parse_mode: "HTML" });
  });

  bot.command("appeal", async (ctx) => {
    if (!isGroupType(ctx.chat?.type)) {
      await ctx.reply("Run /appeal inside the group where you were moderated.");
      return;
    }
    const group = await deps.groups.getGroup(ctx.chat!.id, "display");
    if (!group || group.status !== "active") {
      await ctx.reply("This group is not registered with IT'z GCM.");
      return;
    }
    if (!group.appealsEnabled) {
      await ctx.reply("Appeals are not enabled for this group.");
      return;
    }
    const reason = (ctx.match ?? "").toString().trim();
    if (reason.length < 5) {
      await ctx.reply("Use /appeal <why> with a short explanation.");
      return;
    }
    const created = await deps.appeals.create({
      chatId: ctx.chat!.id,
      userId: ctx.from!.id,
      messageId: ctx.message?.message_id ?? 0,
      reason,
    });
    if (!created) {
      await ctx.reply("Could not record that appeal: storage unavailable. Nothing was saved.");
      return;
    }
    await ctx.reply("✅ Your appeal was recorded. A group administrator will review it.");
  });

  bot.command("appeals", async (ctx) => {
    if (!isGroupType(ctx.chat?.type)) {
      await ctx.reply("Run /appeals inside a group.");
      return;
    }
    if (await denyIfNotGroupStaff(deps, ctx, "/appeals")) return;
    const parts = (ctx.match ?? "").toString().trim().split(/\s+/).filter((p) => p.length > 0);
    const verb = (parts[0] ?? "").toLowerCase();
    const id = (parts[1] ?? "").trim();

    if (verb === "accept" || verb === "reject") {
      if (id.length === 0) {
        await ctx.reply(`Use /appeals ${verb} <appeal_id>.`);
        return;
      }
      const decided = await deps.appeals.decide(id, verb === "accept" ? "accepted" : "rejected", ctx.from!.id);
      if (!decided) {
        await ctx.reply("Could not update that appeal: storage unavailable or unknown id. Nothing was changed.");
        return;
      }
      void deps.moderationAudit({
        chatId: ctx.chat!.id, actorId: ctx.from!.id, targetId: null,
        action: `appeal.${verb}`, outcome: "allowed", dryRun: true, reason: `appeal=${id}`,
      });
      await ctx.reply(
        verb === "accept"
          ? "✅ Appeal accepted. Use /unmute or /unban to lift the restriction."
          : "✅ Appeal rejected.",
      );
      return;
    }

    const pending = await deps.appeals.pending(ctx.chat!.id, 10);
    if (pending.length === 0) {
      await ctx.reply("No pending appeals for this group.");
      return;
    }
    const lines = ["📨 <b>Pending appeals</b>", ""];
    for (const appeal of pending) {
      lines.push(
        `<code>${escapeHtml(appeal.id)}</code> · user <code>${appeal.userId}</code>\n<i>${escapeHtml(appeal.reason.slice(0, 120))}</i>`,
      );
    }
    lines.push("", "/appeals accept &lt;id&gt; · /appeals reject &lt;id&gt;");
    await ctx.reply(lines.join("\n"), { parse_mode: "HTML" });
  });
}
