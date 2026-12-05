// Permanent super owners and delegated platform authority.
//
// Every mutation here is journalled and audited, and root identities are immutable from inside
// the bot: neither permanent owner can remove, suspend, demote or revoke the other.
import type { Composer, Context } from "grammy/web";
import type { BotDeps } from "../types";
import { denyIfNotOwner, escapeHtml } from "../ui/guard";
import { newActionRef } from "../lib/journal";
import {
  entitlementsFor,
  forbidSelfAction,
  isSuperOwner,
  ownerRoster,
  protectRoot,
} from "../lib/superowners";
import { buildEvent, safeAudit } from "../middleware/audit";

function targetOf(text: string): number | null {
  const value = Number(String(text ?? "").trim().split(/\s+/)[0]);
  return Number.isFinite(value) && value > 0 ? value : null;
}

export function registerOwnerManagement(bot: Composer<Context>, deps: BotDeps): void {
  bot.command("owners", async (ctx) => {
    if (await denyIfNotOwner(deps, ctx, "/owners")) return;
    const roster = ownerRoster(deps.config.ownerIds);
    const lines = [
      "👑 <b>PERMANENT SUPER OWNERS</b>",
      "",
      ...roster.map(
        (row, index) =>
          `<b>${index + 1}.</b> <code>${row.userId}</code> · ${row.authority} · ${row.plan}`,
      ),
      "",
      "<i>Both roots hold equal authority. Neither is subordinate.</i>",
      "<i>Phone numbers are contact metadata only and are not stored or shown.</i>",
      "<i>Root identities cannot be removed, suspended, demoted or revoked from inside the bot.</i>",
    ];
    await ctx.reply(lines.join("\n"), { parse_mode: "HTML" });
  });

  bot.command("addowner", async (ctx) => {
    if (await denyIfNotOwner(deps, ctx, "/addowner")) return;
    const target = targetOf(ctx.match as string);
    const verdict = protectRoot(deps.config.ownerIds, ctx.from!.id, target, "delegate");
    const self = forbidSelfAction(ctx.from!.id, target);
    if (!verdict.allowed || !self.allowed) {
      await ctx.reply(`⛔ ${escapeHtml(verdict.allowed ? self.reason : verdict.reason)}`);
      return;
    }
    const outcome = await deps.journal.run(
      {
        actionRef: newActionRef("o"),
        updateId: ctx.update.update_id ?? null,
        actorId: ctx.from!.id,
        chatId: ctx.chat?.id ?? null,
        engine: "core",
        actionType: "owner.delegate",
        args: { target, role: "GLOBAL_OWNER" },
        risk: "material",
        authStatus: "super_owner",
        idempotencyKey: `owner:delegate:${target}`,
      },
      async () => {
        const profile = await deps.users.get(target!);
        if (!profile) throw new Error("that user has never started the bot");
        const ok = await deps.users.setRole(target!, "GLOBAL_OWNER");
        if (!ok) throw new Error("role write failed");
        return { target };
      },
    );
    if (!outcome.ok) {
      await ctx.reply(`⛔ Delegation failed: ${escapeHtml(outcome.error)}`);
      return;
    }
    await safeAudit(
      deps,
      buildEvent(deps, {
        actorId: ctx.from!.id,
        actorUsername: ctx.from?.username ?? null,
        chatId: ctx.chat?.id ?? null,
        chatType: "private",
        action: "owner.delegate",
        outcome: "allowed",
        detail: `delegated ${target}`,
      }),
    );
    await ctx.reply(`✅ <code>${target}</code> is now a delegated global owner.`, {
      parse_mode: "HTML",
    });
  });

  bot.command("removeowner", async (ctx) => {
    if (await denyIfNotOwner(deps, ctx, "/removeowner")) return;
    const target = targetOf(ctx.match as string);
    const verdict = protectRoot(deps.config.ownerIds, ctx.from!.id, target, "remove");
    if (!verdict.allowed) {
      await ctx.reply(`⛔ ${escapeHtml(verdict.reason)}`);
      return;
    }
    const outcome = await deps.journal.run(
      {
        actionRef: newActionRef("o"),
        updateId: ctx.update.update_id ?? null,
        actorId: ctx.from!.id,
        chatId: ctx.chat?.id ?? null,
        engine: "core",
        actionType: "owner.revoke",
        args: { target },
        risk: "material",
        authStatus: "super_owner",
        idempotencyKey: `owner:revoke:${target}`,
      },
      async () => {
        const ok = await deps.users.setRole(target!, "REGISTERED_USER");
        if (!ok) throw new Error("role write failed");
        return { target };
      },
    );
    if (!outcome.ok) {
      await ctx.reply(`⛔ Removal failed: ${escapeHtml(outcome.error)}`);
      return;
    }
    await ctx.reply(`✅ <code>${target}</code> is no longer a delegated owner.`, {
      parse_mode: "HTML",
    });
  });

  bot.command("premium", async (ctx) => {
    // Owner-only: the entitlement view names internal billing state.
    if (await denyIfNotOwner(deps, ctx, "/premium")) return;
    const entitlements = entitlementsFor(deps.config.ownerIds, ctx.from!.id);
    if (!entitlements) {
      await ctx.reply("💎 No internal entitlement on this account.");
      return;
    }
    await ctx.reply(
      [
        "💎 <b>LIFETIME PREMIUM</b>",
        "",
        `plan <code>${entitlements.plan}</code> · expires <b>never</b>`,
        "internal billing <b>none</b>",
        "communities, rules, automation, AI and files: <b>unlimited at the subscription layer</b>",
        "",
        "<i>Telegram API limits and provider limits still apply.</i>",
      ].join("\n"),
      { parse_mode: "HTML" },
    );
  });

  bot.command("grantpremium", async (ctx) => {
    if (await denyIfNotOwner(deps, ctx, "/grantpremium")) return;
    const target = targetOf(ctx.match as string);
    const verdict = protectRoot(deps.config.ownerIds, ctx.from!.id, target, "grant");
    if (!verdict.allowed) {
      await ctx.reply(`⛔ ${escapeHtml(verdict.reason)}`);
      return;
    }
    const ok = await deps.users.setPlan(target!, "LIFETIME_PREMIUM");
    await ctx.reply(
      ok
        ? `✅ Lifetime premium granted to <code>${target}</code>.`
        : "⛔ Could not write that entitlement.",
      { parse_mode: "HTML" },
    );
  });

  bot.command("revokepremium", async (ctx) => {
    if (await denyIfNotOwner(deps, ctx, "/revokepremium")) return;
    const target = targetOf(ctx.match as string);
    const verdict = protectRoot(deps.config.ownerIds, ctx.from!.id, target, "revoke");
    if (!verdict.allowed) {
      await ctx.reply(`⛔ ${escapeHtml(verdict.reason)}`);
      return;
    }
    const ok = await deps.users.setPlan(target!, "FREE");
    await ctx.reply(
      ok
        ? `✅ Premium revoked for <code>${target}</code>.`
        : "⛔ Could not write that entitlement.",
      { parse_mode: "HTML" },
    );
  });

  bot.command("roles", async (ctx) => {
    if (await denyIfNotOwner(deps, ctx, "/roles")) return;
    const lines = [
      "🧩 <b>ROLES</b>",
      "",
      "<b>SUPER_OWNER</b> permanent roots, equal authority, immutable from inside the bot",
      "<b>GLOBAL_OWNER</b> delegated owner, assigned with /addowner",
      "<b>REGISTERED_USER</b> default account",
      "<b>RESTRICTED_USER</b> suspended account",
      "",
      "<i>Not implemented yet: the granular SECURITY / AUTOMATION / CONTENT / SUPPORT / COMMUNITY",
      "administrator roles and per-engine permission matrix.</i>",
    ];
    await ctx.reply(lines.join("\n"), { parse_mode: "HTML" });
  });

  // Visibility is not authorization: every command above re-checks ownership itself.
  void isSuperOwner;
}
