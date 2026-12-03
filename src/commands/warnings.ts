import type { Composer, Context } from "grammy/web";
import { isGroupType } from "../lib/telegram";
import type { GroupConfig } from "../lib/groups";
import type { WarningRow } from "../lib/warnings";
import { denyIfNotGroupStaff, escapeHtml } from "../ui/guard";
import { executeModeration } from "../modules/moderation/executor";
import { humanDuration } from "../modules/moderation/duration";
import { moderationApi } from "./moderation";
import type { BotDeps } from "../types";

interface Target {
  userId: number;
  reason: string;
}

/** Reply target wins; otherwise the first argument must be a numeric user id. */
function resolveTarget(ctx: Context): Target | null {
  const raw = (ctx.match ?? "").toString().trim();
  const replied = ctx.message?.reply_to_message?.from;
  if (replied && !replied.is_bot) {
    return { userId: replied.id, reason: raw };
  }
  const [first, ...rest] = raw.split(/\s+/);
  const id = Number.parseInt(first ?? "", 10);
  if (!Number.isSafeInteger(id) || id <= 0) return null;
  return { userId: id, reason: rest.join(" ").trim() };
}

/**
 * Refuses protected or unverifiable targets. Returns a reason when the target is
 * rejected, null when it is safe to proceed.
 */
async function targetProblem(
  deps: BotDeps,
  ctx: Context,
  userId: number,
): Promise<string | null> {
  if (userId === ctx.me.id) return "The bot cannot be warned.";
  if (userId === ctx.from?.id) return "You cannot warn yourself.";
  if (deps.config.ownerIds.includes(userId)) return "The bot owner is protected.";
  try {
    const member = await ctx.api.getChatMember(ctx.chat!.id, userId);
    if (member.status === "administrator" || member.status === "creator") {
      return "Group administrators are protected.";
    }
  } catch {
    return "Could not verify that member with Telegram. Nothing was changed.";
  }
  return null;
}

function countLine(group: GroupConfig, distinct: number, reliable: boolean): string {
  const base = `Warnings: ${distinct}/${group.warnLimit}`;
  return reliable ? base : `${base} (unverified)`;
}

function recentLines(rows: WarningRow[], limit = 5): string[] {
  return rows.slice(0, limit).map((row) => {
    const when = row.createdAt ? row.createdAt.slice(0, 16).replace("T", " ") : "unknown";
    const why = row.reason ? escapeHtml(row.reason) : "no reason given";
    return `• ${when} — ${why}`;
  });
}

export function registerWarningCommands(bot: Composer<Context>, deps: BotDeps): void {
  bot.command("warn", async (ctx) => {
    if (!isGroupType(ctx.chat?.type)) {
      await ctx.reply("Run /warn inside a group.");
      return;
    }
    if (await denyIfNotGroupStaff(deps, ctx, "/warn")) return;

    const group = await deps.groups.getGroup(ctx.chat!.id, "enforce");
    if (!group) {
      await ctx.reply("This group is not registered with IT'z GCM yet.");
      return;
    }
    const target = resolveTarget(ctx);
    if (!target) {
      await ctx.reply("Reply to the member, or use /warn <user_id> [reason].");
      return;
    }
    const problem = await targetProblem(deps, ctx, target.userId);
    if (problem) {
      await ctx.reply(problem);
      return;
    }

    const issued = await deps.warnings.issue({
      chatId: ctx.chat!.id,
      userId: target.userId,
      updateId: ctx.update.update_id,
      messageId: ctx.message?.message_id ?? null,
      reason: target.reason || "no reason given",
      source: "admin",
      actorId: ctx.from!.id,
      expiryDays: group.warnExpiryDays,
    });

    if (!issued.ok) {
      // A failed create means this warning may be lost. Recorded, never reported as success.
      void deps.moderationAudit({
        chatId: ctx.chat!.id,
        actorId: ctx.from!.id,
        targetId: target.userId,
        action: "warn.issue",
        outcome: "error",
        dryRun: true,
        reason: `create_failed: ${issued.error ?? "unknown"}`,
      });
      await ctx.reply(
        "Warning was NOT recorded: storage unavailable. Nothing was changed. Try again shortly.",
      );
      return;
    }

    const count = await deps.warnings.count(ctx.chat!.id, target.userId, new Date().toISOString());

    // The threshold fires exactly once, when the limit is reached. A later warning does
    // not re-apply it, so nobody is punished twice for the same threshold. An unreliable
    // count never triggers an action.
    let thresholdLine = "";
    if (group.warnAction !== "none" && count.reliable && count.distinct === group.warnLimit) {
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
          action: group.warnAction,
          durationMinutes: group.warnActionMinutes,
          reason: `warning limit reached (${count.distinct}/${group.warnLimit})`,
          updateId: ctx.update.update_id,
          messageId: null,
          force: false,
        },
      );
      if (result.outcome === "allowed") {
        thresholdLine = `✅ Limit reached: ${group.warnAction} applied for ${humanDuration(group.warnActionMinutes)}.`;
      } else if (result.outcome === "dry") {
        thresholdLine = `🧪 Limit reached. Dry run: would ${group.warnAction}. Nothing was sent to Telegram.`;
      } else if (result.outcome === "duplicate") {
        thresholdLine = "ℹ️ Limit reached, but this action already ran for this update.";
      } else {
        thresholdLine = `⛔ Limit reached, but no action ran: ${escapeHtml(result.reason)}`;
      }
    }

    void deps.moderationAudit({
      chatId: ctx.chat!.id,
      actorId: ctx.from!.id,
      targetId: target.userId,
      action: "warn.issue",
      outcome: "allowed",
      dryRun: true,
      reason: `${count.distinct}/${group.warnLimit} ${target.reason || "no reason given"}`.slice(0, 200),
    });

    await ctx.reply(
      [
        "⚠️ <b>Warning recorded</b>",
        "",
        `Member: <code>${target.userId}</code>`,
        `Reason: ${escapeHtml(target.reason || "no reason given")}`,
        countLine(group, count.distinct, count.reliable),
        `Expires after ${group.warnExpiryDays} days`,
        "",
        thresholdLine ||
          (group.warnAction === "none"
            ? "<i>No threshold action is configured for this group.</i>"
            : "<i>Threshold not reached.</i>"),
      ].join("\n"),
      { parse_mode: "HTML" },
    );
  });

  bot.command("warnings", async (ctx) => {
    if (!isGroupType(ctx.chat?.type)) {
      await ctx.reply("Run /warnings inside a group.");
      return;
    }
    if (await denyIfNotGroupStaff(deps, ctx, "/warnings")) return;

    const group = await deps.groups.getGroup(ctx.chat!.id, "enforce");
    if (!group) {
      await ctx.reply("This group is not registered with IT'z GCM yet.");
      return;
    }
    const target = resolveTarget(ctx);
    if (!target) {
      await ctx.reply("Reply to the member, or use /warnings <user_id>.");
      return;
    }

    const now = new Date().toISOString();
    const { rows, reliable, reason } = await deps.warnings.activeRows(
      ctx.chat!.id,
      target.userId,
      now,
    );
    const distinct = new Set(rows.map((row) => row.updateId)).size;

    const lines = [
      "📋 <b>Warnings</b>",
      "",
      `Member: <code>${target.userId}</code>`,
      reliable
        ? `Active warnings: <b>${distinct}</b> of ${group.warnLimit}`
        : `Active warnings: <b>${distinct}</b> of ${group.warnLimit} — <i>unverified</i>`,
    ];
    if (!reliable) {
      lines.push(
        "",
        `<i>Count could not be verified (${escapeHtml(reason)}). Treat it as a lower bound, not a total.</i>`,
      );
    }
    if (rows.length > 0) {
      lines.push("", ...recentLines(rows));
    } else if (reliable) {
      lines.push("", "No active warnings.");
    }
    await ctx.reply(lines.join("\n"), { parse_mode: "HTML" });
  });

  bot.command("unwarn", async (ctx) => {
    if (!isGroupType(ctx.chat?.type)) {
      await ctx.reply("Run /unwarn inside a group.");
      return;
    }
    if (await denyIfNotGroupStaff(deps, ctx, "/unwarn")) return;

    const group = await deps.groups.getGroup(ctx.chat!.id, "enforce");
    if (!group) {
      await ctx.reply("This group is not registered with IT'z GCM yet.");
      return;
    }
    const target = resolveTarget(ctx);
    if (!target) {
      await ctx.reply("Reply to the member, or use /unwarn <user_id>.");
      return;
    }

    const now = new Date().toISOString();
    const revoked = await deps.warnings.revokeLatest(ctx.chat!.id, target.userId, ctx.from!.id, now);

    if (!revoked) {
      void deps.moderationAudit({
        chatId: ctx.chat!.id,
        actorId: ctx.from!.id,
        targetId: target.userId,
        action: "warn.revoke",
        outcome: "error",
        dryRun: true,
        reason: "no active warning or storage unavailable",
      });
      await ctx.reply(
        "Nothing was removed. Either this member has no active warning, or storage could not be read.",
      );
      return;
    }

    const count = await deps.warnings.count(ctx.chat!.id, target.userId, now);
    void deps.moderationAudit({
      chatId: ctx.chat!.id,
      actorId: ctx.from!.id,
      targetId: target.userId,
      action: "warn.revoke",
      outcome: "allowed",
      dryRun: true,
      reason: `revoked ${revoked.id}`.slice(0, 200),
    });

    await ctx.reply(
      [
        "✅ <b>Warning removed</b>",
        "",
        `Member: <code>${target.userId}</code>`,
        countLine(group, count.distinct, count.reliable),
      ].join("\n"),
      { parse_mode: "HTML" },
    );
  });
}
