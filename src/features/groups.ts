import type { Composer, Context } from "grammy/web";
import { isOwner } from "../middleware/owner";
import { isGroupType } from "../lib/telegram";
import { verifyBotPermissions, type GroupConfig } from "../lib/groups";
import type { BotDeps, FeatureModule } from "../types";

const MAX_GROUPS_SHOWN = 8;

function escapeHtml(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function yesNo(value: boolean): string {
  return value ? "on" : "off";
}

/** Read-only rendering. Nothing on this screen can change configuration. */
function renderGroupDetail(group: GroupConfig): string {
  const lines = [
    `<b>${escapeHtml(group.title || "Untitled group")}</b>`,
    `<code>${group.chatId}</code> (${escapeHtml(group.chatType || "unknown")})`,
    "",
    `Status: <b>${escapeHtml(group.status)}</b>`,
    `Dry run: <b>${yesNo(group.dryRun)}</b>`,
    `Enforcement: <b>${yesNo(group.enforcementEnabled)}</b>`,
    "",
    `Anti-spam: ${yesNo(group.antispamEnabled)}`,
    `Anti-link: ${yesNo(group.antilinkEnabled)}`,
    `Welcome: ${yesNo(group.welcomeEnabled)}`,
    `Warn limit: ${group.warnLimit}`,
    "",
    `Bot permissions: ${group.permissionsOk ? "ok" : "missing"}`,
    `<i>${escapeHtml(group.permissionsDetail || "not checked")}</i>`,
    `Config version: ${group.configVersion}`,
    "",
    "Phase 2A.1 is read-only. No moderation action can run yet.",
  ];
  return lines.join("\n");
}

function renderPanel(groups: GroupConfig[]): string {
  if (groups.length === 0) {
    return [
      "<b>Owner control center</b>",
      "",
      "No groups registered yet.",
      "Add the bot to a group as administrator, then send /register there.",
    ].join("\n");
  }
  const active = groups.filter((g) => g.status === "active").length;
  const enforced = groups.filter((g) => g.enforcementEnabled).length;
  return [
    "<b>Owner control center</b>",
    "",
    `Groups: ${groups.length} (${active} active)`,
    `Enforcement enabled: ${enforced}`,
    "",
    "Select a group to inspect it.",
  ].join("\n");
}

function panelKeyboard(groups: GroupConfig[]) {
  const rows = groups
    .slice(0, MAX_GROUPS_SHOWN)
    .map((g) => [
      {
        text: `${g.status === "active" ? "\u25cf" : "\u25cb"} ${(g.title || String(g.chatId)).slice(0, 28)}`,
        callback_data: `p:g:${g.chatId}`,
      },
    ]);
  rows.push([{ text: "Refresh", callback_data: "p:home" }]);
  rows.push([{ text: "Close", callback_data: "p:close" }]);
  return { inline_keyboard: rows };
}

function denyIfNotOwner(deps: BotDeps, ctx: Context): boolean {
  if (isOwner(deps, ctx.from?.id)) return false;
  void ctx.reply("This command is restricted to the bot owner.");
  void deps.moderationAudit({
    chatId: ctx.chat?.id ?? null,
    actorId: ctx.from?.id ?? null,
    targetId: null,
    action: `denied:${ctx.message?.text?.slice(0, 24) ?? "unknown"}`,
    outcome: "denied",
    dryRun: true,
    reason: "not owner",
  });
  return true;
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
      if (denyIfNotOwner(deps, ctx)) return;

      const chatId = ctx.chat!.id;
      const permissions = await verifyBotPermissions(ctx.api, chatId, ctx.me.id);

      try {
        const { created, group } = await deps.groups.registerGroup({
          chatId,
          title: ctx.chat!.title ?? "",
          chatType: ctx.chat!.type,
          actorId: ctx.from!.id,
          permissions,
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
              ? "Phase 2A.1 takes no moderation action."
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
      if (denyIfNotOwner(deps, ctx)) return;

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
      if (denyIfNotOwner(deps, ctx)) return;
      try {
        const groups = await deps.groups.listGroups();
        await ctx.reply(renderPanel(groups), {
          parse_mode: "HTML",
          reply_markup: panelKeyboard(groups),
        });
      } catch (error) {
        deps.log.error("panel failed", { error: String(error).slice(0, 160) });
        await ctx.reply("Panel unavailable: storage read failed. No configuration was changed.");
      }
    });

    bot.callbackQuery(/^p:/, async (ctx) => {
      // Always answer, or the client spinner hangs until it times out.
      await ctx.answerCallbackQuery().catch(() => undefined);

      if (!isOwner(deps, ctx.from?.id)) {
        await ctx.editMessageText("This panel is restricted to the bot owner.").catch(() => undefined);
        return;
      }

      const data = ctx.callbackQuery?.data ?? "";

      if (data === "p:close") {
        await ctx.editMessageText("Panel closed.").catch(() => undefined);
        return;
      }

      try {
        if (data === "p:home") {
          const groups = await deps.groups.listGroups();
          await ctx
            .editMessageText(renderPanel(groups), {
              parse_mode: "HTML",
              reply_markup: panelKeyboard(groups),
            })
            .catch(() => undefined);
          return;
        }

        const match = /^p:g:(-?\d+)$/.exec(data);
        if (!match) {
          await ctx.editMessageText("Unknown action.").catch(() => undefined);
          return;
        }

        const chatId = Number(match[1]);
        const group = await deps.groups.getGroup(chatId, "display");
        if (!group) {
          await ctx.editMessageText("That group is no longer registered.").catch(() => undefined);
          return;
        }

        await ctx
          .editMessageText(renderGroupDetail(group), {
            parse_mode: "HTML",
            reply_markup: {
              inline_keyboard: [[{ text: "Back", callback_data: "p:home" }]],
            },
          })
          .catch(() => undefined);
      } catch (error) {
        deps.log.error("panel callback failed", { error: String(error).slice(0, 160) });
        await ctx.editMessageText("Panel action failed: storage unavailable.").catch(() => undefined);
      }
    });
  },
};
