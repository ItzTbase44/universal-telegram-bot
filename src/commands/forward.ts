import type { Composer, Context } from "grammy/web";
import { parseChannelRef, type ChannelRef } from "../lib/channelref";
import { invalidateRouteCache } from "../modules/forwarding/module";
import { analyseAllowedUpdates } from "../modules/channels/capability";
import { denyIfNotOwner, escapeHtml } from "../ui/guard";
import type { BotDeps } from "../types";

type LooseApi = {
  getChat: (chatId: number | string) => Promise<Record<string, unknown>>;
  getChatMember: (chatId: number | string, userId: number) => Promise<Record<string, unknown>>;
  getWebhookInfo: () => Promise<Record<string, unknown>>;
};

function api(ctx: Context): LooseApi {
  return ctx.api as unknown as LooseApi;
}

function refTarget(ref: ChannelRef): number | string {
  return ref.chatId ?? (ref.username as string);
}

interface ResolvedChat {
  chatId: number;
  title: string;
  chatType: string;
  isAdmin: boolean;
}

/** Verifies with Telegram. Null when the bot cannot see the chat. */
async function resolveChat(ctx: Context, ref: ChannelRef): Promise<ResolvedChat | null> {
  try {
    const chat = await api(ctx).getChat(refTarget(ref));
    const chatId = Number(chat.id ?? 0);
    let isAdmin = false;
    try {
      const member = await api(ctx).getChatMember(chatId, ctx.me.id);
      const status = String(member.status ?? "");
      isAdmin = status === "administrator" || status === "creator";
    } catch {
      isAdmin = false;
    }
    return {
      chatId,
      title: String(chat.title ?? ""),
      chatType: String(chat.type ?? ""),
      isAdmin,
    };
  } catch {
    return null;
  }
}

async function channelSourceWarning(ctx: Context): Promise<string> {
  try {
    const info = await api(ctx).getWebhookInfo();
    const cap = analyseAllowedUpdates(info.allowed_updates);
    if (cap.known && !cap.channelPosts) {
      return "\n<i>⚠️ Channel sources are blocked: channel_post is not in allowed_updates.</i>";
    }
  } catch {
    // Unknown capability is reported by omission rather than guessed.
  }
  return "";
}

export function registerForwardCommands(bot: Composer<Context>, deps: BotDeps): void {
  bot.command("forward", async (ctx) => {
    if (await denyIfNotOwner(deps, ctx, "/forward")) return;
    const routes = await deps.forwardRoutes.all(100);
    const active = routes.filter((route) => route.enabled).length;
    await ctx.reply(
      [
        "🔁 <b>Auto forward</b>",
        "",
        `Routes: ${routes.length} total, ${active} enabled`,
        "",
        "<b>Commands</b>",
        "/addroute &lt;source&gt; &lt;destination&gt; [name]",
        "/routes — list every route",
        "/routeinfo &lt;route id&gt;",
        "/editroute &lt;id&gt; &lt;setting&gt; &lt;value&gt;",
        "/delroute &lt;id&gt;",
        "",
        "<i>Source and destination accept a -100 numeric id or an @username. The bot must administer the destination.</i>",
        await channelSourceWarning(ctx),
      ].join("\n"),
      { parse_mode: "HTML" },
    );
  });

  bot.command("addroute", async (ctx) => {
    if (await denyIfNotOwner(deps, ctx, "/addroute")) return;
    const parts = (ctx.match ?? "").toString().trim().split(/\s+/).filter((p) => p.length > 0);
    if (parts.length < 2) {
      await ctx.reply("Use /addroute <source> <destination> [name].");
      return;
    }
    const sourceRef = parseChannelRef(parts[0] ?? "");
    const destRef = parseChannelRef(parts[1] ?? "");
    if (!sourceRef.ok) {
      await ctx.reply(`⛔ Source: ${escapeHtml(sourceRef.reason)}.`);
      return;
    }
    if (!destRef.ok) {
      await ctx.reply(`⛔ Destination: ${escapeHtml(destRef.reason)}.`);
      return;
    }

    const source = await resolveChat(ctx, sourceRef);
    if (!source) {
      await ctx.reply("⛔ Source chat not found. The bot must be a member of it.");
      return;
    }
    const dest = await resolveChat(ctx, destRef);
    if (!dest) {
      await ctx.reply("⛔ Destination chat not found. The bot must be a member of it.");
      return;
    }
    if (!dest.isAdmin) {
      void deps.moderationAudit({
        chatId: dest.chatId, actorId: ctx.from!.id, targetId: null,
        action: "route.create", outcome: "denied", dryRun: true,
        reason: "bot is not an administrator in the destination",
      });
      await ctx.reply(`⛔ The bot is not an administrator in <b>${escapeHtml(dest.title)}</b>, so it cannot post there.`, { parse_mode: "HTML" });
      return;
    }
    if (source.chatId === dest.chatId) {
      await ctx.reply("⛔ Source and destination are the same chat. Nothing was created.");
      return;
    }

    const name = parts.slice(2).join(" ").slice(0, 60);
    const route = await deps.forwardRoutes.create({
      sourceChatId: source.chatId,
      sourceChatType: source.chatType,
      destChatId: dest.chatId,
      destChatType: dest.chatType,
      name,
      by: ctx.from!.id,
    });
    if (!route) {
      await ctx.reply("⛔ Could not save the route: storage unavailable. Nothing was created.");
      return;
    }
    invalidateRouteCache(source.chatId);
    void deps.moderationAudit({
      chatId: source.chatId, actorId: ctx.from!.id, targetId: null,
      action: "route.create", outcome: "allowed", dryRun: true,
      reason: `${route.routeId} -> ${dest.chatId}`,
    });

    await ctx.reply(
      [
        "✅ <b>Route ready</b>",
        "",
        `ID: <code>${escapeHtml(route.routeId)}</code>`,
        `From: ${escapeHtml(source.title)} <code>${source.chatId}</code>`,
        `To: ${escapeHtml(dest.title)} <code>${dest.chatId}</code>`,
        route.name ? `Name: ${escapeHtml(route.name)}` : "",
        "",
        "<i>Enabled, caption kept, no keyword or media filter.</i>",
        await channelSourceWarning(ctx),
      ].filter((line) => line !== "").join("\n"),
      { parse_mode: "HTML" },
    );
  });

  bot.command("routes", async (ctx) => {
    if (await denyIfNotOwner(deps, ctx, "/routes")) return;
    const routes = await deps.forwardRoutes.all(100);
    if (routes.length === 0) {
      await ctx.reply("No routes yet. Use /addroute.");
      return;
    }
    const lines = ["🔁 <b>Routes</b>", ""];
    for (const route of routes.slice(0, 30)) {
      lines.push(
        `<code>${escapeHtml(route.routeId)}</code> ${route.enabled ? "▶️" : "⏸"} ${escapeHtml(route.sourceChatId.toString())} → ${escapeHtml(route.destChatId.toString())}${route.name ? ` · ${escapeHtml(route.name)}` : ""}`,
      );
    }
    if (routes.length > 30) lines.push(`<i>Showing 30 of ${routes.length}.</i>`);
    await ctx.reply(lines.join("\n"), { parse_mode: "HTML" });
  });

  bot.command("routeinfo", async (ctx) => {
    if (await denyIfNotOwner(deps, ctx, "/routeinfo")) return;
    const routeId = (ctx.match ?? "").toString().trim().split(/\s+/)[0] ?? "";
    const route = await deps.forwardRoutes.byRouteId(routeId);
    if (!route) {
      await ctx.reply("No route with that id. Use /routes to list them.");
      return;
    }
    const count = await deps.forwardEvents.count(route.routeId);
    const recent = await deps.forwardEvents.recent(route.routeId, 5);

    const lines = [
      `🔁 <b>Route ${escapeHtml(route.routeId)}</b>`,
      "",
      `Status: ${route.enabled ? "enabled" : "disabled"}`,
      `From: <code>${route.sourceChatId}</code> (${escapeHtml(route.sourceChatType || "unknown")})`,
      `To: <code>${route.destChatId}</code> (${escapeHtml(route.destChatType || "unknown")})`,
      `Caption: ${escapeHtml(route.captionMode)}${route.captionMode === "custom" ? ` · ${escapeHtml(route.captionTemplate)}` : ""}`,
      `Include: ${route.keywordsInclude.length ? escapeHtml(route.keywordsInclude.join(", ")) : "any"}`,
      `Exclude: ${route.keywordsExclude.length ? escapeHtml(route.keywordsExclude.join(", ")) : "none"}`,
      `Media: ${route.mediaTypes.length ? escapeHtml(route.mediaTypes.join(", ")) : "all"}`,
      "",
      `Events: ${count.value}${count.exact ? "" : "+ (unverified)"}`,
    ];
    if (recent.length > 0) {
      lines.push("", "<b>Recent</b>");
      for (const event of recent) {
        lines.push(
          `· ${escapeHtml(String(event.status ?? "unknown"))} · msg ${escapeHtml(String(event.source_message_id ?? "?"))}${event.error ? ` · ${escapeHtml(String(event.error).slice(0, 40))}` : ""}`,
        );
      }
    }
    if (route.sourceChatType === "channel") {
      lines.push("", "<i>⚠️ Channel sources are blocked: channel_post is not delivered.</i>");
    }
    await ctx.reply(lines.join("\n"), { parse_mode: "HTML" });
  });

  bot.command("editroute", async (ctx) => {
    if (await denyIfNotOwner(deps, ctx, "/editroute")) return;
    const parts = (ctx.match ?? "").toString().trim().split(/\s+/).filter((p) => p.length > 0);
    const routeId = parts[0] ?? "";
    const setting = (parts[1] ?? "").toLowerCase();
    const value = parts.slice(2).join(" ").trim();

    const route = await deps.forwardRoutes.byRouteId(routeId);
    if (!route) {
      await ctx.reply("No route with that id.");
      return;
    }

    const numeric = (raw: string): boolean => raw === "enable" || raw === "disable";
    let patch: Record<string, unknown> | null = null;

    if (numeric(setting)) patch = { enabled: setting === "enable" };
    else if (setting === "caption") {
      if (!["keep", "custom", "strip"].includes(value)) {
        await ctx.reply("Use /editroute <id> caption keep|custom|strip.");
        return;
      }
      patch = { caption_mode: value };
    } else if (setting === "template") patch = { caption_template: value.slice(0, 200) };
    else if (setting === "include") patch = { keywords_include: value.slice(0, 300) };
    else if (setting === "exclude") patch = { keywords_exclude: value.slice(0, 300) };
    else if (setting === "media") patch = { media_types: value.slice(0, 200) };
    else if (setting === "name") patch = { name: value.slice(0, 60) };

    if (!patch) {
      await ctx.reply(
        "Settings: enable, disable, caption, template, include, exclude, media, name.\nExample: /editroute r1 media photo,video",
      );
      return;
    }

    const updated = await deps.forwardRoutes.patch(routeId, patch, ctx.from!.id);
    if (!updated) {
      await ctx.reply("⛔ Could not save: storage unavailable. Nothing was changed.");
      return;
    }
    invalidateRouteCache(updated.sourceChatId);
    void deps.moderationAudit({
      chatId: updated.sourceChatId, actorId: ctx.from!.id, targetId: null,
      action: `route.${setting}`, outcome: "allowed", dryRun: true, reason: value.slice(0, 100),
    });
    await ctx.reply(`✅ Route <code>${escapeHtml(routeId)}</code> updated.`, { parse_mode: "HTML" });
  });

  bot.command("delroute", async (ctx) => {
    if (await denyIfNotOwner(deps, ctx, "/delroute")) return;
    const routeId = (ctx.match ?? "").toString().trim().split(/\s+/)[0] ?? "";
    const route = await deps.forwardRoutes.byRouteId(routeId);
    if (!route) {
      await ctx.reply("No route with that id.");
      return;
    }
    const removed = await deps.forwardRoutes.remove(routeId);
    if (!removed) {
      await ctx.reply("⛔ Could not remove: storage unavailable. Nothing was changed.");
      return;
    }
    invalidateRouteCache(route.sourceChatId);
    void deps.moderationAudit({
      chatId: route.sourceChatId, actorId: ctx.from!.id, targetId: null,
      action: "route.delete", outcome: "allowed", dryRun: true, reason: routeId,
    });
    await ctx.reply(`✅ Route <code>${escapeHtml(routeId)}</code> disabled.`, { parse_mode: "HTML" });
  });
}
