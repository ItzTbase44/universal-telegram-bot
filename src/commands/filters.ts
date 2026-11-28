import type { Composer, Context } from "grammy/web";
import { isGroupType } from "../lib/telegram";
import { validateRegex } from "../modules/filters/safe-regex";
import { denyIfNotGroupStaff, escapeHtml } from "../ui/guard";
import type { BotDeps } from "../types";

const RULE_KINDS = ["domain_allow", "domain_deny", "keyword_deny", "keyword_allow", "regex"] as const;
type RuleKind = (typeof RULE_KINDS)[number];

const FLAGS: Record<string, string> = {
  invites: "block_invites",
  contacts: "block_contacts",
  forwards: "block_forwards",
  stickers: "block_stickers",
  gifs: "block_gifs",
  documents: "block_documents",
  photos: "block_photos",
  videos: "block_videos",
};

function isRuleKind(value: string): value is RuleKind {
  return (RULE_KINDS as readonly string[]).includes(value);
}

function argText(ctx: Context): string {
  return (ctx.match ?? "").toString().trim();
}

function ruleSummary(kind: string): string {
  switch (kind) {
    case "domain_allow": return "allowed domain";
    case "domain_deny": return "blocked domain";
    case "keyword_deny": return "blocked keyword";
    case "keyword_allow": return "exempt keyword";
    case "regex": return "regex";
    default: return kind;
  }
}

export function registerFilterCommands(bot: Composer<Context>, deps: BotDeps): void {
  const guard = async (ctx: Context, label: string): Promise<boolean> => {
    if (!isGroupType(ctx.chat?.type)) {
      await ctx.reply(`Run ${label} inside a group.`);
      return true;
    }
    if (await denyIfNotGroupStaff(deps, ctx, label)) return true;
    const group = await deps.groups.getGroup(ctx.chat!.id, "enforce");
    if (!group) {
      await ctx.reply("This group is not registered with IT'z GCM yet. Run /register first.");
      return true;
    }
    return false;
  };

  bot.command("filters", async (ctx) => {
    if (await guard(ctx, "/filters")) return;
    const group = (await deps.groups.getGroup(ctx.chat!.id, "enforce"))!;
    const rules = await deps.filters.list(ctx.chat!.id);
    const raw = argText(ctx);
    const [verb, ...rest] = raw.split(/\s+/);
    const sub = (verb ?? "").toLowerCase();

    if (sub === "mode") {
      const value = (rest[0] ?? "").toLowerCase();
      if (value !== "off" && value !== "dry" && value !== "active") {
        await ctx.reply("Use /filters mode off, /filters mode dry or /filters mode active.");
        return;
      }
      const updated = await deps.groups.updateFilterConfig(ctx.chat!.id, { filter_mode: value }, ctx.from!.id);
      if (!updated) {
        await ctx.reply("Could not save that: storage unavailable. Nothing was changed.");
        return;
      }
      void deps.moderationAudit({
        chatId: ctx.chat!.id, actorId: ctx.from!.id, targetId: null,
        action: "filters.mode", outcome: "allowed", dryRun: true, reason: `mode=${value}`,
      });
      await ctx.reply(`✅ Filter mode set to <b>${escapeHtml(value)}</b>.`, { parse_mode: "HTML" });
      return;
    }

    if (sub === "links") {
      const value = (rest[0] ?? "").toLowerCase();
      if (value !== "allow" && value !== "deny" && value !== "allowlist") {
        await ctx.reply("Use /filters links allow, /filters links deny or /filters links allowlist.");
        return;
      }
      const updated = await deps.groups.updateFilterConfig(ctx.chat!.id, { link_policy: value }, ctx.from!.id);
      if (!updated) {
        await ctx.reply("Could not save that: storage unavailable. Nothing was changed.");
        return;
      }
      void deps.moderationAudit({
        chatId: ctx.chat!.id, actorId: ctx.from!.id, targetId: null,
        action: "filters.links", outcome: "allowed", dryRun: true, reason: `policy=${value}`,
      });
      await ctx.reply(`✅ Link policy set to <b>${escapeHtml(value)}</b>.`, { parse_mode: "HTML" });
      return;
    }

    if (sub === "block") {
      const flag = (rest[0] ?? "").toLowerCase();
      const state = (rest[1] ?? "").toLowerCase();
      const column = FLAGS[flag];
      if (!column || (state !== "on" && state !== "off")) {
        await ctx.reply(
          `Use /filters block <flag> on|off\nFlags: ${Object.keys(FLAGS).join(", ")}`,
        );
        return;
      }
      const updated = await deps.groups.updateFilterConfig(ctx.chat!.id, { [column]: state === "on" }, ctx.from!.id);
      if (!updated) {
        await ctx.reply("Could not save that: storage unavailable. Nothing was changed.");
        return;
      }
      void deps.moderationAudit({
        chatId: ctx.chat!.id, actorId: ctx.from!.id, targetId: null,
        action: "filters.block", outcome: "allowed", dryRun: true, reason: `${flag}=${state}`,
      });
      await ctx.reply(`✅ <b>${escapeHtml(flag)}</b> blocking is now ${state}.`, { parse_mode: "HTML" });
      return;
    }

    if (sub === "remove") {
      const id = (rest[0] ?? "").trim();
      if (id.length === 0) {
        await ctx.reply("Use /filters remove <rule_id>. See /filters list for ids.");
        return;
      }
      const owned = rules.find((rule) => rule.id === id);
      if (!owned) {
        await ctx.reply("No rule with that id belongs to this group. Nothing was removed.");
        return;
      }
      const removed = await deps.filters.remove(ctx.chat!.id, id);
      if (!removed) {
        await ctx.reply("Could not remove that rule: storage unavailable. Nothing was changed.");
        return;
      }
      void deps.moderationAudit({
        chatId: ctx.chat!.id, actorId: ctx.from!.id, targetId: null,
        action: "filters.remove", outcome: "allowed", dryRun: true, reason: `rule=${id}`,
      });
      await ctx.reply("✅ Rule removed.");
      return;
    }

    if (sub === "list") {
      if (rules.length === 0) {
        await ctx.reply("No filter rules yet. Add one with /addfilter.");
        return;
      }
      const lines = ["📋 <b>Filter rules</b>", ""];
      for (const rule of rules.slice(0, 25)) {
        lines.push(
          `<code>${escapeHtml(rule.id)}</code> · ${escapeHtml(ruleSummary(rule.kind))} · <code>${escapeHtml(rule.pattern)}</code>${rule.enabled ? "" : " · disabled"}`,
        );
      }
      if (rules.length > 25) lines.push("", `<i>Showing 25 of ${rules.length}.</i>`);
      await ctx.reply(lines.join("\n"), { parse_mode: "HTML" });
      return;
    }

    const counts = new Map<string, number>();
    for (const rule of rules) counts.set(rule.kind, (counts.get(rule.kind) ?? 0) + 1);
    const on = (value: boolean): string => (value ? "on" : "off");

    await ctx.reply(
      [
        "🚫 <b>Content filters</b>",
        "",
        `Mode: <b>${escapeHtml(group.filterMode)}</b>`,
        `Links: <b>${escapeHtml(group.linkPolicy)}</b> · max ${group.maxLinks} per message`,
        "",
        "<b>Blocking</b>",
        `Invites: ${on(group.blockInvites)} · Contacts: ${on(group.blockContacts)} · Forwards: ${on(group.blockForwards)}`,
        `Stickers: ${on(group.blockStickers)} · GIFs: ${on(group.blockGifs)} · Documents: ${on(group.blockDocuments)}`,
        `Photos: ${on(group.blockPhotos)} · Videos: ${on(group.blockVideos)}`,
        "",
        "<b>Rules</b>",
        `Domains allowed: ${counts.get("domain_allow") ?? 0} · denied: ${counts.get("domain_deny") ?? 0}`,
        `Keywords blocked: ${counts.get("keyword_deny") ?? 0} · exempt: ${counts.get("keyword_allow") ?? 0}`,
        `Regex: ${counts.get("regex") ?? 0}`,
        "",
        "<b>Commands</b>",
        "/filters mode off|dry|active",
        "/filters links allow|deny|allowlist",
        "/filters block &lt;flag&gt; on|off",
        "/filters list · /filters remove &lt;id&gt;",
        "/addfilter &lt;kind&gt; &lt;pattern&gt; · /removefilter &lt;id&gt;",
        "",
        "<i>Nothing is deleted, and no member is muted, kicked or banned in this build.</i>",
      ].join("\n"),
      { parse_mode: "HTML" },
    );
  });

  bot.command("addfilter", async (ctx) => {
    if (await guard(ctx, "/addfilter")) return;
    const raw = argText(ctx);
    const [kindRaw, ...rest] = raw.split(/\s+/);
    const kind = (kindRaw ?? "").toLowerCase();
    const pattern = rest.join(" ").trim();

    if (!isRuleKind(kind) || pattern.length === 0) {
      await ctx.reply(
        [
          "Usage: /addfilter <kind> <pattern>",
          `Kinds: ${RULE_KINDS.join(", ")}`,
          "Example: /addfilter domain_deny spam.example.com",
        ].join("\n"),
      );
      return;
    }

    if (kind === "regex") {
      const check = validateRegex(pattern, "i");
      if (!check.ok) {
        void deps.moderationAudit({
          chatId: ctx.chat!.id, actorId: ctx.from!.id, targetId: null,
          action: "filters.add", outcome: "denied", dryRun: true,
          reason: `unsafe regex: ${check.reason ?? "rejected"}`,
        });
        await ctx.reply(`That regex was rejected: ${escapeHtml(check.reason ?? "unsafe")}. Nothing was added.`);
        return;
      }
    }

    if (kind === "domain_allow" || kind === "domain_deny") {
      const host = pattern.toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").split("/")[0] ?? "";
      if (!host.includes(".") || host.length > 100) {
        await ctx.reply("That does not look like a domain. Example: spam.example.com");
        return;
      }
    }

    const added = await deps.filters.add(ctx.chat!.id, {
      kind, pattern, flags: kind === "regex" ? "i" : "", note: "", actorId: ctx.from!.id,
    });
    if (!added.ok) {
      void deps.moderationAudit({
        chatId: ctx.chat!.id, actorId: ctx.from!.id, targetId: null,
        action: "filters.add", outcome: "error", dryRun: true,
        reason: `create_failed: ${added.error ?? "unknown"}`,
      });
      await ctx.reply("Could not save that rule: storage unavailable. Nothing was changed.");
      return;
    }

    void deps.moderationAudit({
      chatId: ctx.chat!.id, actorId: ctx.from!.id, targetId: null,
      action: "filters.add", outcome: "allowed", dryRun: true,
      reason: `${kind}: ${pattern}`.slice(0, 200),
    });
    await ctx.reply(`✅ Added ${escapeHtml(ruleSummary(kind))}: <code>${escapeHtml(pattern)}</code>`, { parse_mode: "HTML" });
  });

  bot.command("removefilter", async (ctx) => {
    if (await guard(ctx, "/removefilter")) return;
    const id = argText(ctx).split(/\s+/)[0] ?? "";
    if (id.length === 0) {
      await ctx.reply("Use /removefilter <rule_id>. See /filters list for ids.");
      return;
    }
    const rules = await deps.filters.list(ctx.chat!.id);
    if (!rules.some((rule) => rule.id === id)) {
      await ctx.reply("No rule with that id belongs to this group. Nothing was removed.");
      return;
    }
    const removed = await deps.filters.remove(ctx.chat!.id, id);
    if (!removed) {
      await ctx.reply("Could not remove that rule: storage unavailable. Nothing was changed.");
      return;
    }
    void deps.moderationAudit({
      chatId: ctx.chat!.id, actorId: ctx.from!.id, targetId: null,
      action: "filters.remove", outcome: "allowed", dryRun: true, reason: `rule=${id}`,
    });
    await ctx.reply("✅ Rule removed.");
  });

  bot.command("links", async (ctx) => {
    if (await guard(ctx, "/links")) return;
    const group = (await deps.groups.getGroup(ctx.chat!.id, "enforce"))!;
    const rules = await deps.filters.list(ctx.chat!.id);
    const allowed = rules.filter((r) => r.kind === "domain_allow");
    const denied = rules.filter((r) => r.kind === "domain_deny");
    await ctx.reply(
      [
        "🔗 <b>Links</b>",
        "",
        `Policy: <b>${escapeHtml(group.linkPolicy)}</b>`,
        `Max per message: ${group.maxLinks}`,
        `Invite blocking: ${group.blockInvites ? "on" : "off"}`,
        "",
        `<b>Allowed domains</b> (${allowed.length})`,
        allowed.length === 0 ? "<i>none</i>" : allowed.slice(0, 10).map((r) => `· <code>${escapeHtml(r.pattern)}</code>`).join("\n"),
        "",
        `<b>Blocked domains</b> (${denied.length})`,
        denied.length === 0 ? "<i>none</i>" : denied.slice(0, 10).map((r) => `· <code>${escapeHtml(r.pattern)}</code>`).join("\n"),
      ].join("\n"),
      { parse_mode: "HTML" },
    );
  });
}
