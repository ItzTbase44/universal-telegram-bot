import type { Composer, Context } from "grammy/web";
import { denyIfNotOwner } from "../ui/guard";
import { groupsScreen, logsScreen, statusScreen } from "../ui/panel";
import type { BotDeps } from "../types";

export function registerOwnerCommands(bot: Composer<Context>, deps: BotDeps): void {
  bot.command("status", async (ctx) => {
    if (await denyIfNotOwner(deps, ctx, "/status")) return;
    const groups = await deps.groups.listGroups();
    const screen = statusScreen(groups, deps.build);
    await ctx.reply(screen.text, { parse_mode: "HTML" }).catch(() => undefined);
  });

  bot.command("groups", async (ctx) => {
    if (await denyIfNotOwner(deps, ctx, "/groups")) return;
    const groups = await deps.groups.listGroups();
    const screen = groupsScreen(groups);
    await ctx
      .reply(screen.text, { parse_mode: "HTML", reply_markup: screen.keyboard })
      .catch(() => undefined);
  });

  bot.command("logs", async (ctx) => {
    if (await denyIfNotOwner(deps, ctx, "/logs")) return;
    const rows = await deps.auditLog.recent(10);
    const screen = logsScreen(rows);
    await ctx
      .reply(screen.text, { parse_mode: "HTML", reply_markup: screen.keyboard })
      .catch(() => undefined);
  });
}
