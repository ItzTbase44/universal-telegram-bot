import type { Composer, Context } from "grammy/web";
import { isGroupType } from "../lib/telegram";
import { denyIfNotGroupStaff, escapeHtml } from "../ui/guard";
import type { BotDeps } from "../types";

const MODES = ["off", "dry", "active"] as const;
type Mode = (typeof MODES)[number];

function isMode(value: string): value is Mode {
  return (MODES as readonly string[]).includes(value);
}

export function registerAntiSpamCommand(bot: Composer<Context>, deps: BotDeps): void {
  bot.command("antispam", async (ctx) => {
    if (!isGroupType(ctx.chat?.type)) {
      await ctx.reply("Run /antispam inside a group.");
      return;
    }
    if (await denyIfNotGroupStaff(deps, ctx, "/antispam")) return;

    const group = await deps.groups.getGroup(ctx.chat!.id, "enforce");
    if (!group) {
      await ctx.reply("This group is not registered with IT'z GCM yet. Run /register first.");
      return;
    }

    const requested = (ctx.match ?? "").toString().trim().toLowerCase();

    if (requested.length === 0) {
      await ctx.reply(
        [
          "🛡 <b>Anti-spam</b>",
          "",
          `Mode: <b>${escapeHtml(group.antispamMode)}</b>`,
          "",
          "<b>Thresholds</b>",
          `Flood: ${group.floodMaxMessages} messages / ${group.floodWindowSeconds}s`,
          `Duplicates: ${group.duplicateMaxRepeats} repeats / ${group.duplicateWindowSeconds}s`,
          `Mentions: ${group.maxMentions} · Emojis: ${group.maxEmojis}`,
          `Punctuation run: ${group.maxPunctuationRun} · Chars: ${group.maxChars}`,
          `New member grace: ${group.newMemberGraceSeconds}s`,
          "",
          "<b>off</b> no detection · <b>dry</b> detect and log · <b>active</b> detect and record intent",
          "",
          "<i>No message is ever deleted, and no member is muted, kicked or banned in this build.</i>",
          "",
          "Change with <code>/antispam dry</code>",
        ].join("\n"),
        { parse_mode: "HTML" },
      );
      return;
    }

    if (!isMode(requested)) {
      await ctx.reply("Use /antispam off, /antispam dry or /antispam active.");
      return;
    }

    const updated = await deps.groups.setAntispamMode(ctx.chat!.id, requested, ctx.from!.id);
    if (!updated) {
      void deps.moderationAudit({
        chatId: ctx.chat!.id, actorId: ctx.from!.id, targetId: null,
        action: "antispam.mode", outcome: "error", dryRun: true,
        reason: "storage unavailable",
      });
      await ctx.reply("Could not save that: storage unavailable. Nothing was changed.");
      return;
    }

    void deps.moderationAudit({
      chatId: ctx.chat!.id, actorId: ctx.from!.id, targetId: null,
      action: "antispam.mode", outcome: "allowed", dryRun: true,
      reason: `mode=${requested}`,
    });

    await ctx.reply(
      [
        `✅ Anti-spam mode set to <b>${escapeHtml(requested)}</b>.`,
        "",
        requested === "active"
          ? "<i>Active mode records what it would have done. Enforcement actions arrive with the moderation engine.</i>"
          : requested === "dry"
            ? "<i>Detections are logged and never acted on.</i>"
            : "<i>Detection is off for this group.</i>",
      ].join("\n"),
      { parse_mode: "HTML" },
    );
  });
}
