import type { Composer, Context } from "grammy/web";
import { isChannelType, parseChannelRef, type ChannelRef } from "../lib/channelref";
import { analyseAllowedUpdates } from "../modules/channels/capability";
import { denyIfNotOwner, escapeHtml } from "../ui/guard";
import type { BotDeps } from "../types";

type LooseApi = {
  getChat: (chatId: number | string) => Promise<Record<string, unknown>>;
  getChatMember: (chatId: number | string, userId: number) => Promise<Record<string, unknown>>;
  getChatMemberCount: (chatId: number | string) => Promise<number>;
  getWebhookInfo: () => Promise<Record<string, unknown>>;
};

function api(ctx: Context): LooseApi {
  return ctx.api as unknown as LooseApi;
}

function target(ref: ChannelRef): number | string {
  return ref.chatId ?? (ref.username as string);
}

interface Resolved {
  chatId: number;
  title: string;
  chatType: string;
  description: string;
  isAdmin: boolean;
  rights: string;
  members: number;
}

/** Verifies with Telegram. Returns null when the target is not a channel the bot can see. */
async function resolveChannel(ctx: Context, ref: ChannelRef): Promise<Resolved | null> {
  try {
    const chat = await api(ctx).getChat(target(ref));
    const chatType = String(chat.type ?? "");
    if (!isChannelType(chatType)) return null;

    const chatId = Number(chat.id ?? 0);
    let isAdmin = false;
    let rights = "not an administrator";
    try {
      const member = await api(ctx).getChatMember(chatId, ctx.me.id);
      const status = String(member.status ?? "");
      isAdmin = status === "administrator" || status === "creator";
      const canPost = member.can_post_messages === true;
      const canEdit = member.can_edit_messages === true;
      const canDelete = member.can_delete_messages === true;
      rights = `post ${canPost ? "yes" : "no"} · edit ${canEdit ? "yes" : "no"} · delete ${canDelete ? "yes" : "no"}`;
    } catch {
      rights = "rights could not be read";
    }

    let members = 0;
    try {
      members = await api(ctx).getChatMemberCount(chatId);
    } catch {
      members = 0;
    }

    return {
      chatId,
      title: String(chat.title ?? ""),
      chatType,
      description: String(chat.description ?? ""),
      isAdmin,
      rights,
      members,
    };
  } catch {
    return null;
  }
}

async function capabilityLine(ctx: Context): Promise<string> {
  try {
    const info = await api(ctx).getWebhookInfo();
    const cap = analyseAllowedUpdates(info.allowed_updates);
    if (!cap.known) {
      return "Channel posts: <b>unknown</b> — the webhook does not report allowed_updates.";
    }
    if (!cap.channelPosts) {
      return "Channel posts: <b>not delivered</b> — <code>channel_post</code> is absent from allowed_updates.\n<i>Monitoring cannot work until that is changed, and changing it is forbidden here.</i>";
    }
    return `Channel posts: <b>delivered</b> · edits: ${cap.editedChannelPosts ? "delivered" : "not delivered"}`;
  } catch {
    return "Channel posts: <b>unknown</b> — webhook info could not be read.";
  }
}

export function registerChannelCommands(bot: Composer<Context>, deps: BotDeps): void {
  bot.command("channel", async (ctx) => {
    if (await denyIfNotOwner(deps, ctx, "/channel")) return;
    await ctx.reply(
      [
        "📡 <b>Channel manager</b>",
        "",
        await capabilityLine(ctx),
        "",
        "<b>Commands</b>",
        "/addchannel &lt;id or @username&gt;",
        "/channels — registered channels",
        "/channelinfo &lt;id&gt;",
        "/channelsettings &lt;id&gt;",
        "/removechannel &lt;id&gt;",
        "",
        "<i>Owner only. A channel is only registered when Telegram confirms the bot administers it.</i>",
      ].join("\n"),
      { parse_mode: "HTML" },
    );
  });

  bot.command("addchannel", async (ctx) => {
    if (await denyIfNotOwner(deps, ctx, "/addchannel")) return;
    const raw = (ctx.match ?? "").toString().trim();
    const parsed = parseChannelRef(raw);
    if (!parsed.ok) {
      await ctx.reply(`⛔ ${escapeHtml(parsed.reason)}.\nExample: /addchannel -1001234567890 or /addchannel @mychannel`);
      return;
    }

    const channel = await resolveChannel(ctx, parsed);
    if (!channel) {
      await ctx.reply("⛔ That is not a channel this bot can see. Check the id and that the bot is a member.");
      return;
    }
    if (!channel.isAdmin) {
      void deps.moderationAudit({
        chatId: channel.chatId, actorId: ctx.from!.id, targetId: null,
        action: "channel.register", outcome: "denied", dryRun: true,
        reason: "bot is not an administrator in the channel",
      });
      await ctx.reply(
        `⛔ Not registered: the bot is not an administrator in <b>${escapeHtml(channel.title)}</b>.\n<i>${escapeHtml(channel.rights)}</i>`,
        { parse_mode: "HTML" },
      );
      return;
    }

    const saved = await deps.channels.register({
      chatId: channel.chatId,
      title: channel.title,
      chatType: channel.chatType,
      description: channel.description,
      by: ctx.from!.id,
      permissionsOk: channel.isAdmin,
      permissionsDetail: channel.rights,
      memberCount: channel.members,
    });
    if (!saved) {
      await ctx.reply("⛔ Could not save: storage unavailable. Nothing was registered.");
      return;
    }
    void deps.moderationAudit({
      chatId: channel.chatId, actorId: ctx.from!.id, targetId: null,
      action: "channel.register", outcome: "allowed", dryRun: true,
      reason: channel.title.slice(0, 120),
    });

    await ctx.reply(
      [
        "✅ <b>Channel registered</b>",
        "",
        `Title: ${escapeHtml(channel.title)}`,
        `ID: <code>${channel.chatId}</code>`,
        `Members: ${channel.members || "unavailable"}`,
        `Rights: ${escapeHtml(channel.rights)}`,
        "",
        await capabilityLine(ctx),
      ].join("\n"),
      { parse_mode: "HTML" },
    );
  });

  bot.command("channels", async (ctx) => {
    if (await denyIfNotOwner(deps, ctx, "/channels")) return;
    const list = await deps.channels.list(20);
    if (list.length === 0) {
      await ctx.reply("No channels registered yet. Use /addchannel.");
      return;
    }
    const lines = ["📡 <b>Registered channels</b>", ""];
    for (const channel of list) {
      lines.push(
        `· <code>${channel.chatId}</code> ${escapeHtml(channel.title || "untitled")} — ${escapeHtml(channel.status)} · monitoring ${channel.postMonitoring ? "on" : "off"}`,
      );
    }
    lines.push("", await capabilityLine(ctx));
    await ctx.reply(lines.join("\n"), { parse_mode: "HTML" });
  });

  bot.command("channelinfo", async (ctx) => {
    if (await denyIfNotOwner(deps, ctx, "/channelinfo")) return;
    const parsed = parseChannelRef((ctx.match ?? "").toString());
    if (!parsed.ok) {
      await ctx.reply(`⛔ ${escapeHtml(parsed.reason)}.`);
      return;
    }
    const live = await resolveChannel(ctx, parsed);
    if (!live) {
      await ctx.reply("⛔ That is not a channel this bot can see.");
      return;
    }
    const stored = await deps.channels.get(live.chatId);
    const posts = await deps.channelPosts.count(live.chatId);

    await ctx.reply(
      [
        "ℹ️ <b>Channel information</b>",
        "",
        `Title: ${escapeHtml(live.title)}`,
        `ID: <code>${live.chatId}</code>`,
        `Members: ${live.members || "unavailable"}`,
        `Description: ${escapeHtml(live.description || "none")}`,
        "",
        `Registered: ${stored ? escapeHtml(stored.status) : "<i>not registered</i>"}`,
        `Monitoring: ${stored?.postMonitoring ? "on" : "off"}`,
        `Bot rights: ${escapeHtml(live.rights)}`,
        `Recorded posts: ${posts.value}${posts.exact ? "" : "+ (unverified)"}`,
        "",
        await capabilityLine(ctx),
      ].join("\n"),
      { parse_mode: "HTML" },
    );
  });

  bot.command("channelsettings", async (ctx) => {
    if (await denyIfNotOwner(deps, ctx, "/channelsettings")) return;
    const parts = (ctx.match ?? "").toString().trim().split(/\s+/).filter((p) => p.length > 0);
    const parsed = parseChannelRef(parts[0] ?? "");
    if (!parsed.ok) {
      await ctx.reply(`⛔ ${escapeHtml(parsed.reason)}.\nUse /channelsettings <id> [verb].`);
      return;
    }
    const live = await resolveChannel(ctx, parsed);
    if (!live) {
      await ctx.reply("⛔ That is not a channel this bot can see.");
      return;
    }
    const channel = await deps.channels.get(live.chatId);
    if (!channel || channel.status === "unregistered") {
      await ctx.reply("That channel is not registered. Use /addchannel first.");
      return;
    }

    const verb = (parts[1] ?? "").toLowerCase();
    const value = (parts[2] ?? "").toLowerCase();

    if (verb === "monitoring" || verb === "notify") {
      if (value !== "on" && value !== "off") {
        await ctx.reply(`Use /channelsettings ${live.chatId} ${verb} on|off.`);
        return;
      }
      const patch = verb === "monitoring"
        ? { post_monitoring: value === "on" }
        : { notifications_enabled: value === "on" };
      const updated = await deps.channels.patchConfig(live.chatId, patch, ctx.from!.id);
      if (!updated) {
        await ctx.reply("⛔ Could not save: storage unavailable. Nothing was changed.");
        return;
      }
      void deps.moderationAudit({
        chatId: live.chatId, actorId: ctx.from!.id, targetId: null,
        action: `channel.${verb}`, outcome: "allowed", dryRun: true, reason: value,
      });
      await ctx.reply(`✅ Channel ${verb} is now <b>${value}</b>.`, { parse_mode: "HTML" });
      return;
    }

    if (verb === "enable" || verb === "disable") {
      const updated = await deps.channels.patchConfig(
        live.chatId, { status: verb === "enable" ? "active" : "disabled" }, ctx.from!.id,
      );
      if (!updated) {
        await ctx.reply("⛔ Could not save: storage unavailable. Nothing was changed.");
        return;
      }
      await ctx.reply(`✅ Channel is now <b>${verb === "enable" ? "active" : "disabled"}</b>.`, { parse_mode: "HTML" });
      return;
    }

    if (verb === "reset") {
      if (value !== "confirm") {
        await ctx.reply(`Run /channelsettings ${live.chatId} reset confirm to restore defaults.`);
        return;
      }
      const updated = await deps.channels.patchConfig(live.chatId, {
        post_monitoring: false, notifications_enabled: true, feature_enabled: true,
      }, ctx.from!.id);
      if (!updated) {
        await ctx.reply("⛔ Could not reset: storage unavailable. Nothing was changed.");
        return;
      }
      await ctx.reply("✅ Channel settings reset to defaults.");
      return;
    }

    await ctx.reply(
      [
        "⚙️ <b>Channel settings</b>",
        "",
        `Title: ${escapeHtml(channel.title || live.title)}`,
        `ID: <code>${channel.chatId}</code>`,
        `Status: ${escapeHtml(channel.status)}`,
        `Post monitoring: ${channel.postMonitoring ? "on" : "off"}`,
        `Notifications: ${channel.notificationsEnabled ? "on" : "off"}`,
        `Bot rights: ${escapeHtml(live.rights)}`,
        "",
        `<b>Commands</b>`,
        `/channelsettings ${channel.chatId} monitoring on|off`,
        `/channelsettings ${channel.chatId} notify on|off`,
        `/channelsettings ${channel.chatId} enable|disable`,
        `/channelsettings ${channel.chatId} reset confirm`,
        "",
        await capabilityLine(ctx),
      ].join("\n"),
      { parse_mode: "HTML" },
    );
  });

  bot.command("removechannel", async (ctx) => {
    if (await denyIfNotOwner(deps, ctx, "/removechannel")) return;
    const parsed = parseChannelRef((ctx.match ?? "").toString());
    if (!parsed.ok) {
      await ctx.reply(`⛔ ${escapeHtml(parsed.reason)}.\nUse /removechannel <id>.`);
      return;
    }
    const live = await resolveChannel(ctx, parsed);
    const chatId = live?.chatId ?? parsed.chatId;
    if (chatId === null) {
      await ctx.reply("⛔ Give the numeric channel id to remove.");
      return;
    }
    const removed = await deps.channels.unregister(chatId);
    if (!removed) {
      await ctx.reply("That channel is not registered. Nothing was changed.");
      return;
    }
    void deps.moderationAudit({
      chatId, actorId: ctx.from!.id, targetId: null,
      action: "channel.unregister", outcome: "allowed", dryRun: true, reason: "unregistered",
    });
    await ctx.reply("✅ Channel unregistered. Its configuration is no longer used.");
  });
}
