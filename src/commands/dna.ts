// /dna — Community DNA, configuration history, comparison, restore, export and import.
//
// Every branch starts with a live Telegram administrator check for the requesting user
// and a live check that the bot itself holds the rights it is about to rely on. A
// restore only writes whitelisted settings, and the reply says plainly that a restore
// cannot bring back messages, members or history.

import type { Composer, Context } from "grammy/web";
import type { BotDeps } from "../types";
import { isGroupType } from "../lib/telegram";
import { buildEvent, safeAudit } from "../middleware/audit";
import { denyIfNotGroupStaff, escapeHtml } from "../ui/guard";
import { performRollback } from "../lib/rollback";
import { cloneCommunity } from "../lib/clone";
import {
  DNA_TO_COLUMN,
  compareDna,
  dnaFromGroup,
  exportDna,
  parseDna,
  renderDifferences,
  validateImport,
  type Dna,
} from "../lib/dna";

function isAdminStatus(status: unknown): boolean {
  const value = String(status ?? "");
  return value === "administrator" || value === "creator";
}

export function registerDnaCommands(bot: Composer<Context>, deps: BotDeps): void {
  async function denyIfNotCommunityAdmin(ctx: Context, chatId: number): Promise<boolean> {
    try {
      const member = await ctx.api.getChatMember(chatId, ctx.from!.id);
      if (isAdminStatus((member as unknown as Record<string, unknown>).status)) return false;
    } catch {
      // Unreadable membership is a refusal, not a pass.
    }
    await safeAudit(
      deps,
      buildEvent(deps, {
        actorId: ctx.from!.id,
        actorUsername: ctx.from?.username ?? null,
        chatId,
        chatType: isGroupType(ctx.chat?.type) ? "group" : "channel",
        action: "denied:dna",
        outcome: "denied",
        detail: "not a Telegram administrator",
      }),
    );
    await ctx.reply("⛔ Only a Telegram administrator of this community can do that.").catch(() => undefined);
    return true;
  }

  async function resolveTarget(ctx: Context, arg: string): Promise<number | null> {
    if (isGroupType(ctx.chat?.type)) return ctx.chat!.id;
    const trimmed = arg.trim();
    if (!/^-?\d+$/.test(trimmed)) return null;
    return Number(trimmed);
  }

  bot.command("dna", async (ctx) => {
    if (await denyIfNotGroupStaff(deps, ctx, "/dna")) return;
    const raw = (ctx.match ?? "").toString().trim();
    const [sub = "show", ...rest] = raw.split(/\s+/);
    const restText = raw.slice(sub.length).trim();

    // In private the community must be named: /dna <chat id> [action]
    let chatId: number | null;
    let action = sub.toLowerCase();
    let tail = restText;
    if (!isGroupType(ctx.chat?.type)) {
      chatId = await resolveTarget(ctx, sub);
      if (chatId === null) {
        await ctx.reply(
          "Send /dna inside the community, or /dna <chat id> in private.\n" +
            "Actions: history, compare <a> <b>, restore <version>, export, import <json>",
        );
        return;
      }
      const next = rest[0];
      action = next ? next.toLowerCase() : "show";
      tail = restText.slice(next ? next.length : 0).trim();
    } else {
      chatId = ctx.chat!.id;
    }

    if (await denyIfNotCommunityAdmin(ctx, chatId)) return;

    const group = await deps.groups.getGroup(chatId);
    if (!group) {
      await ctx.reply("⛔ This community is not registered. Use /register in the group first.").catch(() => undefined);
      return;
    }
    const current = dnaFromGroup(group as unknown as Record<string, unknown>);

    if (action === "show") {
      const latest = await deps.configVersions.latest(chatId);
      const lines = [
        `🧬 <b>COMMUNITY DNA</b> — ${group.title}`,
        "",
        `Config version: <b>${group.configVersion}</b>`,
        `Snapshots stored: <b>${latest ? latest.version : 0}</b>`,
        latest ? `Last snapshot: ${String(latest.at ?? "").slice(0, 19).replace("T", " ")} UTC` : "No snapshot yet.",
        "",
        `Language: ${group.language} · Dry run: ${group.dryRun ? "on" : "off"}`,
        `Anti-spam: ${group.antispamMode} · Filters: ${group.filterMode} · Moderation: ${group.moderationMode}`,
        `Welcome: ${group.welcomeEnabled ? "on" : "off"} · Goodbye: ${group.goodbyeEnabled ? "on" : "off"}`,
        "",
        "<i>history · compare &lt;a&gt; &lt;b&gt; · restore &lt;version&gt; · export · import &lt;json&gt; · clone &lt;source id&gt;</i>",
      ];
      await ctx.reply(lines.join("\n"), {
        parse_mode: "HTML",
        reply_markup: {
          inline_keyboard: [
            [{ text: "🕓 History", callback_data: `d:h:${chatId}` }],
            [{ text: "📤 Export", callback_data: `d:e:${chatId}` }],
          ],
        },
      });
      return;
    }

    if (action === "history") {
      const rows = await deps.configVersions.history(chatId, 5);
      if (rows.length === 0) {
        await ctx.reply("No snapshots stored yet. A snapshot is written on the next settings change.");
        return;
      }
      const lines = [`🧬 <b>Configuration history</b> — ${group.title}`, ""];
      for (const row of rows) {
        const dna = parseDna(row.config) ?? {};
        lines.push(
          `v${row.version} · ${String(row.at ?? "").slice(0, 16).replace("T", " ")} · ${row.reason || "change"}` +
            `\n   language ${dna.language ?? "—"}, antispam ${dna.antispam_mode ?? "—"}, welcome ${dna.welcome_enabled ? "on" : "off"}`,
        );
      }
      await ctx.reply(lines.join("\n"), { parse_mode: "HTML" });
      return;
    }

    if (action === "compare") {
      const [a, b] = tail.split(/\s+/).map((v) => Number(v));
      const left = Number.isFinite(a) ? (await deps.configVersions.history(chatId, 50)).find((r) => Number(r.version) === Number(a)) ?? null : null;
      const right = Number.isFinite(b) ? (await deps.configVersions.history(chatId, 50)).find((r) => Number(r.version) === Number(b)) ?? null : null;
      const fromDna = left ? parseDna(left.config) : current;
      const toDna = right ? parseDna(right.config) : current;
      if (!fromDna || !toDna) {
        await ctx.reply("⛔ Those versions were not found. Use /dna history to see stored versions.");
        return;
      }
      const differences = compareDna(fromDna, toDna);
      await ctx.reply(
        `🧬 <b>Compare</b> ${left ? `v${left.version}` : "current"} → ${right ? `v${right.version}` : "current"}\n\n` +
          differences.slice(0, 12).map((d) => `• ${d.field}: ${String(d.from ?? "—")} → ${String(d.to ?? "—")}`).join("\n") ||
          "No differences.",
        { parse_mode: "HTML" },
      );
      return;
    }

    if (action === "export") {
      const payload = exportDna(chatId, group.title, current);
      await ctx.reply(`🧬 <b>Export</b> (no secrets)\n<pre>${payload.replace(/[<>&]/g, "")}</pre>`, {
        parse_mode: "HTML",
      });
      return;
    }

    if (action === "restore") {
      const version = Number(tail.split(/\s+/)[0]);
      if (!Number.isFinite(version)) {
        await ctx.reply("Use /dna restore <version>. See /dna history.");
        return;
      }
      const result = await performRollback(deps, {
        chatId,
        version,
        actorId: ctx.from!.id,
        updateId: ctx.update.update_id ?? null,
        reason: "text_command",
      });
      if (!result.ok) {
        await deps.systemEvents({
          kind: "system",
          actorId: ctx.from?.id ?? null,
          chatId,
          action: "dna.rollback.fail",
          outcome: "error",
          detail: `v${version} stage=${result.stage} ${result.state ?? ""} ${result.error ?? ""}`.slice(0, 240),
        }).catch(() => undefined);
        await ctx.reply(
          `⛔ Restore stopped at <b>${escapeHtml(result.stage)}</b>: ${escapeHtml(result.error ?? result.state ?? "unknown")}\n` +
            "<i>Nothing was changed.</i>",
          { parse_mode: "HTML" },
        );
        return;
      }
      await safeAudit(
        deps,
        buildEvent(deps, {
          actorId: ctx.from!.id,
          actorUsername: ctx.from?.username ?? null,
          chatId,
          chatType: "group",
          action: "dna.restore",
          outcome: "allowed",
          detail: `restored version ${version} as ${result.newVersion}`,
        }),
      );
      await ctx.reply(
        `✅ Restored version ${version}. Configuration is now <b>v${result.newVersion}</b> (${result.settings} settings).\n` +
          "<i>Settings only. Messages and members cannot be recovered.</i>",
        { parse_mode: "HTML" },
      );
      return;
    }

    if (action === "import") {
      const result = validateImport(tail);
      if (!result.ok) {
        await ctx.reply(`⛔ Import rejected: ${result.reason}. Nothing was changed.`);
        return;
      }
      const patch: Record<string, unknown> = {};
      for (const [field, value] of Object.entries(result.dna)) {
        const column = DNA_TO_COLUMN[field as keyof typeof DNA_TO_COLUMN];
        if (column) patch[column] = value;
      }
      const saved = await deps.groups.patchConfig(chatId, patch, ctx.from!.id);
      if (!saved) {
        await ctx.reply("⛔ Import failed. Nothing was changed.");
        return;
      }
      await safeAudit(
        deps,
        buildEvent(deps, {
          actorId: ctx.from!.id,
          actorUsername: ctx.from?.username ?? null,
          chatId,
          chatType: "group",
          action: "dna.import",
          outcome: "allowed",
          detail: `${Object.keys(patch).length} settings`,
        }),
      );
      await ctx.reply(`✅ Imported ${Object.keys(patch).length} settings into <b>${group.title}</b>.`, {
        parse_mode: "HTML",
      });
      return;
    }


    if (action === "clone") {
      const parts = tail.split(/\s+/).filter(Boolean);
      const sourceId = Number(parts[0]);
      const confirmed = (parts[1] ?? "").toLowerCase() === "confirm";
      if (!Number.isFinite(sourceId)) {
        await ctx.reply("Use /dna clone <source chat id> to preview, then add confirm to apply.");
        return;
      }
      if (sourceId === chatId) {
        await ctx.reply("⛔ Source and target are the same community.");
        return;
      }
      // The person must administer both sides. Cloning is a write on the target and a
      // read of the source, so both checks are required.
      let sourceAdmin = false;
      try {
        const member = await ctx.api.getChatMember(sourceId, ctx.from!.id);
        sourceAdmin = isAdminStatus((member as unknown as Record<string, unknown>).status);
      } catch {
        sourceAdmin = false;
      }
      if (!sourceAdmin) {
        await ctx.reply("⛔ You must be an administrator of the source community as well.");
        return;
      }
      const source = await deps.groups.getGroup(sourceId);
      if (!source) {
        await ctx.reply("⛔ That source community is not registered with this bot.");
        return;
      }
      const sourceDna = dnaFromGroup(source as unknown as Record<string, unknown>);
      const differences = compareDna(current, sourceDna);
      if (differences.length === 0) {
        await ctx.reply("Nothing to clone: the settings already match.");
        return;
      }
      if (!confirmed) {
        await ctx.reply(
          `🧬 <b>Clone preview</b>\n${source.title} → ${group.title}\n\n` +
            `${renderDifferences(differences)}\n\n` +
            `<i>Send /dna clone ${sourceId} confirm to apply these ${differences.length} settings.</i>`,
          { parse_mode: "HTML" },
        );
        return;
      }
      const clone = await cloneCommunity(
        { groups: deps.groups, journal: deps.journal },
        {
          sourceId,
          sourceVersion: source.configVersion,
          targetChatId: chatId,
          sourceDna,
          actorId: ctx.from!.id,
          updateId: Number(ctx.update.update_id ?? 0),
        },
      );
      if (!clone.ok) {
        await ctx.reply(
          clone.reason === "uncertain"
            ? "⚠️ Clone outcome uncertain. Open /dna show before trying again; nothing is resent automatically."
            : clone.reason === "already"
              ? "This clone was already applied. Nothing was sent again."
              : clone.reason === "empty"
                ? "Nothing to clone: no allowlisted setting differs."
              : "⛔ Clone failed. Nothing was changed.",
        );
        return;
      }
      await safeAudit(
        deps,
        buildEvent(deps, {
          actorId: ctx.from!.id,
          actorUsername: ctx.from?.username ?? null,
          chatId,
          chatType: "group",
          action: "dna.clone",
          outcome: "allowed",
          detail: `from ${sourceId}, ${clone.fields} settings`,
        }),
      );
      await ctx.reply(
        `✅ Cloned ${clone.fields} settings from <b>${source.title}</b> into <b>${group.title}</b>.\n` +
          "<i>Settings only. No member, message or credential was copied.</i>",
        { parse_mode: "HTML" },
      );
      return;
    }

    await ctx.reply("Unknown action. Use: show, history, compare, restore, export, import, clone.");
  });
}
