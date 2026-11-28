import type { Composer, Context } from "grammy/web";
import { isGroupType } from "../lib/telegram";
import { isOwner } from "../middleware/owner";
import type { BotDeps } from "../types";
import { COMMANDS } from "./catalog";

export function registerHelp(bot: Composer<Context>, deps: BotDeps): void {
  bot.command("help", async (ctx) => {
    const owner = isOwner(deps, ctx.from?.id);
    const inGroup = isGroupType(ctx.chat?.type);

    // Admin commands are only listed for real administrators. A failed lookup means
    // they are not listed, which is the safe direction.
    let admin = owner;
    if (inGroup && !owner) {
      try {
        const member = await ctx.api.getChatMember(ctx.chat!.id, ctx.from!.id);
        admin = member.status === "administrator" || member.status === "creator";
      } catch {
        admin = false;
      }
    }

    const visible = COMMANDS.filter((spec) => {
      if (spec.scope === "owner") return owner && !inGroup;
      if (spec.scope === "ownerGroup") return owner && inGroup;
      if (spec.scope === "groupAdmin") return inGroup && admin;
      if (spec.scope === "group") return inGroup;
      return true;
    });

    const lines = [
      "<b>IT'z GCM — commands</b>",
      "",
      ...visible.map((spec) => `/${spec.command} — ${spec.description}`),
    ];
    if (!inGroup && owner) lines.push("", "Open /panel for the control center.");
    if (inGroup && !admin) lines.push("", "Group configuration is managed by the bot owner.");
    await ctx.reply(lines.join("\n"), { parse_mode: "HTML" });
  });
}
