import type { Composer, Context } from "grammy/web";
import { isGroupType } from "../lib/telegram";
import { isOwner } from "../middleware/owner";
import { verifyBotPermissions } from "../lib/groups";
import { denyIfNotOwner, escapeHtml } from "../ui/guard";
import {
  expiredScreen,
  groupListScreen,
  groupRulesScreen,
  groupViewScreen,
  groupsScreen,
  helpScreen,
  homeScreen,
  logsScreen,
  rulesListScreen,
  securityScreen,
  statusScreen,
  type Screen,
} from "../ui/panel";
import type { BotDeps, FeatureModule } from "../types";

/** Edits the current message in place. Never sends a new one, so taps never spam the chat. */
async function show(ctx: Context, screen: Screen): Promise<void> {
  const options: Record<string, unknown> = { parse_mode: "HTML" };
  if (screen.keyboard) options.reply_markup = screen.keyboard;
  try {
    await ctx.editMessageText(screen.text, options as never);
  } catch {
    // "message is not modified" on a repeated tap, or the edit window has closed.
    // Swallowing it is deliberate: a fallback send would duplicate on every tap.
  }
}

async function home(deps: BotDeps, ctx: Context): Promise<Screen> {
  const groups = await deps.groups.listGroups();
  return homeScreen(groups, deps.build, ctx.me.username ?? "ItzGCMbot");
}

/**
 * Maps callback data to a screen. Returns null for anything unknown, which includes
 * the legacy `p:` namespace, so old messages get a friendly expired notice.
 * Chat IDs from callback data are only ever used to look up a stored record.
 */
async function resolveScreen(deps: BotDeps, data: string, ctx: Context): Promise<Screen | null> {
  switch (data) {
    case "panel:home":
    case "panel:refresh":
    case "nav:back":
      return home(deps, ctx);
    case "panel:groups":
      return groupsScreen(await deps.groups.listGroups());
    case "panel:status":
      return statusScreen(await deps.groups.listGroups(), deps.build);
    case "panel:logs":
      return logsScreen(await deps.auditLog.recent(8));
    case "panel:security":
      return securityScreen(await deps.groups.listGroups(), deps.config.ownerIds.length);
    case "panel:help":
      return helpScreen(true, false);
    case "group:list":
      return groupListScreen(await deps.groups.listGroups());
    case "group:ruleslist":
      return rulesListScreen(await deps.groups.listGroups());
    case "nav:close":
      return { text: "Control center closed." };
    default:
      break;
  }

  const view = /^group:view:(-?\d{1,20})$/.exec(data);
  if (view) {
    const group = await deps.groups.getGroup(Number(view[1]), "display");
    return group ? groupViewScreen(group) : expiredScreen();
  }

  const rules = /^group:rules:(-?\d{1,20})$/.exec(data);
  if (rules) {
    const group = await deps.groups.getGroup(Number(rules[1]), "display");
    return group ? groupRulesScreen(group) : expiredScreen();
  }

  return null;
}

export const groupsFeature: FeatureModule = {
  key: "groups",
  name: "Group management",
  phase: 2,
  implemented: true,
  register(bot: Composer<Context>, deps: BotDeps) {
    bot.command("register", async (ctx) => {
      if (!isGroupType(ctx.chat?.type)) {
        await ctx.reply("Run /register inside the group you want to register.");
        return;
      }
      if (await denyIfNotOwner(deps, ctx, "/register")) return;

      const chatId = ctx.chat!.id;
      const permissions = await verifyBotPermissions(ctx.api, chatId, ctx.me.id);
      // A real count at registration time, or null. Never a guess.
      let memberCount: number | null = null;
      try {
        memberCount = await ctx.api.getChatMemberCount(chatId);
      } catch {
        memberCount = null;
      }

      try {
        const { created, group } = await deps.groups.registerGroup({
          chatId,
          title: ctx.chat!.title ?? "",
          chatType: ctx.chat!.type,
          actorId: ctx.from!.id,
          permissions,
          memberCount,
        });

        await deps.moderationAudit({
          chatId,
          actorId: ctx.from!.id,
          targetId: null,
          action: created ? "group.register" : "group.reregister",
          outcome: "allowed",
          dryRun: true,
          reason: permissions.detail,
        });

        await ctx.reply(
          [
            created ? "<b>Group registered</b>" : "<b>Group updated</b>",
            "",
            `Chat: <code>${chatId}</code>`,
            `Bot permissions: ${permissions.ok ? "ok" : "missing"}`,
            `<i>${escapeHtml(permissions.detail)}</i>`,
            "",
            "Dry run is on and enforcement is off.",
            permissions.ok
              ? "No moderation action runs in this build."
              : "Grant delete messages and restrict members before enforcement can ever be enabled.",
          ].join("\n"),
          { parse_mode: "HTML" },
        );
      } catch (error) {
        deps.log.error("register failed", { chat_id: chatId, error: String(error).slice(0, 160) });
        await ctx.reply("Registration failed: storage unavailable. Nothing was changed.");
      }
    });

    bot.command("unregister", async (ctx) => {
      if (!isGroupType(ctx.chat?.type)) {
        await ctx.reply("Run /unregister inside the group.");
        return;
      }
      if (await denyIfNotOwner(deps, ctx, "/unregister")) return;

      const chatId = ctx.chat!.id;
      try {
        const removed = await deps.groups.unregisterGroup(chatId, ctx.from!.id);
        await deps.moderationAudit({
          chatId,
          actorId: ctx.from!.id,
          targetId: null,
          action: "group.unregister",
          outcome: removed ? "allowed" : "error",
          dryRun: true,
          reason: removed ? "unregistered" : "not registered",
        });
        await ctx.reply(
          removed
            ? "Group unregistered. Enforcement and all features are off."
            : "This group is not registered.",
        );
      } catch (error) {
        deps.log.error("unregister failed", { chat_id: chatId, error: String(error).slice(0, 160) });
        await ctx.reply("Unregister failed: storage unavailable. Configuration was not changed.");
      }
    });

    bot.command("panel", async (ctx) => {
      if (await denyIfNotOwner(deps, ctx, "/panel")) return;
      if (ctx.chat?.type !== "private") {
        // The control center must never be posted into a group where members can see it.
        const username = ctx.me.username ?? "ItzGCMbot";
        await ctx.reply(`Open the control center in a private chat: https://t.me/${username}`);
        return;
      }
      try {
        const screen = await home(deps, ctx);
        await ctx.reply(screen.text, {
          parse_mode: "HTML",
          reply_markup: screen.keyboard,
        });
      } catch (error) {
        deps.log.error("panel failed", { error: String(error).slice(0, 160) });
        await ctx.reply("Panel unavailable: storage read failed. No configuration was changed.");
      }
    });

    // Single callback entry point: every callback query is answered, including legacy
    // and malformed data, so the client spinner never hangs.
    bot.on("callback_query", async (ctx) => {
      await ctx.answerCallbackQuery().catch(() => undefined);

      if (!isOwner(deps, ctx.from?.id)) {
        await show(ctx, { text: "🔒 This control center is restricted to the bot owner." });
        return;
      }

      try {
        const screen = await resolveScreen(deps, ctx.callbackQuery?.data ?? "", ctx);
        await show(ctx, screen ?? expiredScreen());
      } catch (error) {
        deps.log.error("callback failed", { error: String(error).slice(0, 160) });
        await show(ctx, {
          text: "⚠️ Could not load that screen: storage unavailable. Nothing was changed.",
        });
      }
    });
  },
};
