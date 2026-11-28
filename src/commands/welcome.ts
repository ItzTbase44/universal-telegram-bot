import type { Composer, Context } from "grammy/web";
import { isGroupType } from "../lib/telegram";
import type { GroupConfig } from "../lib/groups";
import { checkTemplate, MAX_TEMPLATE_LENGTH, PREVIEW_VALUES, renderTemplate } from "../modules/welcome/template";
import { denyIfNotGroupStaff, escapeHtml } from "../ui/guard";
import type { BotDeps } from "../types";

type Kind = "welcome" | "goodbye";

const FIELDS: Record<Kind, { enabled: keyof GroupConfig; text: keyof GroupConfig; label: string }> = {
  welcome: { enabled: "welcomeEnabled", text: "welcomeText", label: "Welcome" },
  goodbye: { enabled: "goodbyeEnabled", text: "goodbyeText", label: "Goodbye" },
};

const DEFAULT_WELCOME = "Welcome {first_name} to {chat_title}!";
const DEFAULT_GOODBYE = "Goodbye {first_name}. Take care!";

function enabledValue(group: GroupConfig, kind: Kind): boolean {
  return kind === "welcome" ? group.welcomeEnabled : group.goodbyeEnabled;
}

function textValue(group: GroupConfig, kind: Kind): string {
  return kind === "welcome" ? group.welcomeText : group.goodbyeText;
}

export function registerWelcomeCommands(bot: Composer<Context>, deps: BotDeps): void {
  const makeHandler = (kind: Kind) => async (ctx: Context): Promise<void> => {
    if (!isGroupType(ctx.chat?.type)) {
      await ctx.reply(`Run /${kind} inside a group.`);
      return;
    }
    if (await denyIfNotGroupStaff(deps, ctx, `/${kind}`)) return;

    const group = await deps.groups.getGroup(ctx.chat!.id, "enforce");
    if (!group) {
      await ctx.reply("This group is not registered with IT'z GCM yet. Run /register first.");
      return;
    }

    const raw = (ctx.match ?? "").toString().trim();
    const [verbRaw, ...rest] = raw.split(/\s+/);
    const verb = (verbRaw ?? "").toLowerCase();
    const body = rest.join(" ").trim();
    const label = FIELDS[kind].label;

    if (verb === "on" || verb === "off") {
      const column = kind === "welcome" ? "welcome_enabled" : "goodbye_enabled";
      const updated = await deps.groups.patchConfig(ctx.chat!.id, { [column]: verb === "on" }, ctx.from!.id);
      if (!updated) {
        await ctx.reply("Could not save that: storage unavailable. Nothing was changed.");
        return;
      }
      void deps.moderationAudit({
        chatId: ctx.chat!.id, actorId: ctx.from!.id, targetId: null,
        action: `${kind}.toggle`, outcome: "allowed", dryRun: true, reason: verb,
      });
      await ctx.reply(`✅ ${label} messages are now <b>${verb}</b>.`, { parse_mode: "HTML" });
      return;
    }

    if (verb === "set") {
      if (body.length === 0) {
        await ctx.reply(`Use /${kind} set <text>. Variables: {first_name}, {last_name}, {username}, {user_id}, {chat_title}, {member_count}`);
        return;
      }
      const check = checkTemplate(body);
      if (!check.ok) {
        void deps.moderationAudit({
          chatId: ctx.chat!.id, actorId: ctx.from!.id, targetId: null,
          action: `${kind}.set`, outcome: "denied", dryRun: true,
          reason: `invalid template: ${check.reason ?? "rejected"}`,
        });
        await ctx.reply(`⛔ Template rejected: ${escapeHtml(check.reason ?? "invalid")}.\nNothing was changed.`);
        return;
      }
      const column = kind === "welcome" ? "welcome_text" : "goodbye_text";
      const updated = await deps.groups.patchConfig(ctx.chat!.id, { [column]: body }, ctx.from!.id);
      if (!updated) {
        await ctx.reply("Could not save that: storage unavailable. Nothing was changed.");
        return;
      }
      void deps.moderationAudit({
        chatId: ctx.chat!.id, actorId: ctx.from!.id, targetId: null,
        action: `${kind}.set`, outcome: "allowed", dryRun: true, reason: body.slice(0, 120),
      });
      await ctx.reply(`✅ ${label} template saved.`);
      return;
    }

    if (verb === "preview") {
      const template = textValue(group, kind) || (kind === "welcome" ? DEFAULT_WELCOME : DEFAULT_GOODBYE);
      const rendered = renderTemplate(template, PREVIEW_VALUES);
      await ctx.reply(
        [
          `👁 <b>${label} preview</b>`,
          "",
          rendered.ok ? rendered.text : `<i>${escapeHtml(rendered.error ?? "cannot render")}</i>`,
          "",
          "<i>Sample data only. No real member was messaged.</i>",
        ].join("\n"),
        { parse_mode: "HTML" },
      );
      return;
    }

    if (kind === "welcome" && (verb === "cleanup" || verb === "button")) {
      const state = rest[0]?.toLowerCase();
      if (state !== "on" && state !== "off") {
        await ctx.reply(`Use /welcome ${verb} on|off.`);
        return;
      }
      const column = verb === "cleanup" ? "welcome_cleanup" : "welcome_rules_button";
      const updated = await deps.groups.patchConfig(ctx.chat!.id, { [column]: state === "on" }, ctx.from!.id);
      if (!updated) {
        await ctx.reply("Could not save that: storage unavailable. Nothing was changed.");
        return;
      }
      await ctx.reply(`✅ Welcome ${verb} is now <b>${state}</b>.`, { parse_mode: "HTML" });
      return;
    }

    const current = textValue(group, kind);
    await ctx.reply(
      [
        `${kind === "welcome" ? "👋" : "👋"} <b>${label}</b>`,
        "",
        `Status: <b>${enabledValue(group, kind) ? "on" : "off"}</b>`,
        `Template: ${current ? `<code>${escapeHtml(current)}</code>` : "<i>none set</i>"}`,
        kind === "welcome"
          ? `Cleanup join message: ${group.welcomeCleanup ? "on" : "off"} · Rules button: ${group.welcomeRulesButton ? "on" : "off"}`
          : "",
        "",
        `<b>Commands</b>`,
        `/${kind} on|off`,
        `/${kind} set &lt;text&gt;`,
        `/${kind} preview`,
        kind === "welcome" ? "/welcome cleanup on|off · /welcome button on|off" : "",
        "",
        "<b>Variables</b>",
        "{first_name} {last_name} {username} {user_id} {chat_title} {member_count}",
        `<i>Templates are plain text, max ${MAX_TEMPLATE_LENGTH} characters. Unknown variables are rejected.</i>`,
      ].filter((line) => line !== "").join("\n"),
      { parse_mode: "HTML" },
    );
  };

  bot.command("welcome", makeHandler("welcome"));
  bot.command("goodbye", makeHandler("goodbye"));

  bot.command("setrules", async (ctx) => {
    if (!isGroupType(ctx.chat?.type)) {
      await ctx.reply("Run /setrules inside a group.");
      return;
    }
    if (await denyIfNotGroupStaff(deps, ctx, "/setrules")) return;
    const group = await deps.groups.getGroup(ctx.chat!.id, "enforce");
    if (!group) {
      await ctx.reply("This group is not registered with IT'z GCM yet. Run /register first.");
      return;
    }
    const text = (ctx.match ?? "").toString().trim();
    if (text.length === 0) {
      await ctx.reply("Use /setrules <text>. Members read them with /rules.");
      return;
    }
    if (text.length > 2000) {
      await ctx.reply("Rules are too long. Keep them under 2000 characters.");
      return;
    }
    const updated = await deps.groups.patchConfig(ctx.chat!.id, { rules_text: text }, ctx.from!.id);
    if (!updated) {
      await ctx.reply("Could not save that: storage unavailable. Nothing was changed.");
      return;
    }
    void deps.moderationAudit({
      chatId: ctx.chat!.id, actorId: ctx.from!.id, targetId: null,
      action: "rules.set", outcome: "allowed", dryRun: true, reason: text.slice(0, 120),
    });
    await ctx.reply("✅ Rules saved. Members can read them with /rules.");
  });
}
