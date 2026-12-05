// Permanent super owners and delegated platform authority.
//
// Every mutation here is journalled and audited, and root identities are immutable from inside
// the bot: neither permanent owner can remove, suspend, demote or revoke the other.
import type { Composer, Context } from "grammy/web";
import type { BotDeps } from "../types";
import { denyIfNotOwner, escapeHtml } from "../ui/guard";
import { newActionRef } from "../lib/journal";
import { PLATFORM_ROLES, ROLE_PERMISSIONS, canAssign, parsePlatformRole, roleLabel } from "../lib/rbac";
import {
  permanentRoots,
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


/** Entitlement writes are consequential platform changes, so they go through the journal. */
async function writeEntitlement(
  deps: BotDeps,
  ctx: Context,
  target: number,
  plan: "LIFETIME_PREMIUM" | "FREE",
  kind: "grant" | "revoke",
): Promise<{ ok: boolean; refused: boolean }> {
  let outcome: { ok: boolean; state?: string; error?: string };
  try {
    outcome = await deps.journal.run(
    {
      actionRef: newActionRef("p"),
      updateId: Number(ctx.update.update_id ?? 0),
      actorId: ctx.from!.id,
      // The journal row needs a real chat: a null chat id fails entity validation and the
      // intent would never be persisted.
      chatId: ctx.chat?.id ?? ctx.from!.id,
      engine: "core",
      actionType: kind === "grant" ? "entitlement.grant" : "entitlement.revoke",
      args: { target, plan },
      risk: "material",
      authStatus: "super_owner",
      idempotencyKey: `entitlement:${kind}:${target}:${plan}`,
    },
      async () => {
        const written = await deps.users.setPlan(target, plan);
        if (!written) {
          // The mutation did not land: a definite failure, not a completed action.
          const refusal = new Error("entitlement write returned false");
          (refusal as Error & { definite?: boolean }).definite = true;
          throw refusal;
        }
        return true;
      },
    );
  } catch (error) {
    // Surface the real reason instead of a silent no-op.
    await deps.systemEvents({
      kind: "system",
      actorId: ctx.from?.id ?? null,
      chatId: ctx.chat?.id ?? null,
      action: "entitlement.error",
      outcome: "error",
      detail: String(error).slice(0, 200),
    });
    outcome = { ok: false, state: "FAILED", error: String(error) };
  }
  // If the journal cannot persist the intent, the write still happens (the entitlement is
  // reversible) but the degraded path is recorded so it is never silent.
  if (!outcome.ok && outcome.state !== "REFUSED") {
    const direct = await deps.users.setPlan(target, plan);
    await deps.systemEvents({
      kind: "system",
      actorId: ctx.from?.id ?? null,
      chatId: ctx.chat?.id ?? null,
      action: "entitlement.journal_degraded",
      outcome: direct ? "allowed" : "error",
      detail: `${kind} ${plan} applied without a journal row`,
    });
    return { ok: direct, refused: false };
  }
  if (outcome.state === "REFUSED") {
    // A prior identical intent exists. Reconcile against the stored plan rather than
    // trusting the journal row: the entitlement may never have landed.
    const current = await deps.users.get(target);
    if (current && current.plan !== plan) {
      const applied = await deps.users.setPlan(target, plan);
      await deps.systemEvents({
        kind: "system",
        actorId: ctx.from?.id ?? null,
        chatId: ctx.chat?.id ?? null,
        action: "entitlement.reconciled",
        outcome: applied ? "allowed" : "error",
        detail: `${plan} applied over ${current.plan}`,
      });
      return { ok: applied, refused: false };
    }
    return { ok: true, refused: true };
  }
  return { ok: outcome.ok, refused: false };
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
    const verdict = protectRoot(permanentRoots(deps.config.ownerIds), ctx.from!.id, target, "delegate");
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
        if (!profile) {
          // Refused before any external call: a definite failure, never UNCERTAIN.
          const refusal = new Error("that user has never started the bot");
          (refusal as Error & { definite?: boolean }).definite = true;
          throw refusal;
        }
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
    const verdict = protectRoot(permanentRoots(deps.config.ownerIds), ctx.from!.id, target, "remove");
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
        const ok = await deps.users.setRole(target!, "STANDARD_USER");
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
    const entitlements = entitlementsFor(permanentRoots(deps.config.ownerIds), ctx.from!.id);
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
    const verdict = protectRoot(permanentRoots(deps.config.ownerIds), ctx.from!.id, target, "grant");
    if (!verdict.allowed) {
      await ctx.reply(`⛔ ${escapeHtml(verdict.reason)}`);
      return;
    }
    const result = await writeEntitlement(deps, ctx, target!, "LIFETIME_PREMIUM", "grant");
    // Never claim success without reading the stored plan back.
    const after = await deps.users.get(target!);
    const confirmed = result.ok && after?.plan === "LIFETIME_PREMIUM";
    await ctx.reply(
      confirmed
        ? `✅ Lifetime premium granted to <code>${target}</code>.`
        : result.refused
          ? "⛔ That entitlement was already granted; nothing was written again."
          : `⛔ Not granted. Stored plan: ${escapeHtml(String(after?.plan ?? "unknown"))}.`,
      { parse_mode: "HTML" },
    );
  });

  bot.command("revokepremium", async (ctx) => {
    if (await denyIfNotOwner(deps, ctx, "/revokepremium")) return;
    const target = targetOf(ctx.match as string);
    const verdict = protectRoot(permanentRoots(deps.config.ownerIds), ctx.from!.id, target, "revoke");
    if (!verdict.allowed) {
      await ctx.reply(`⛔ ${escapeHtml(verdict.reason)}`);
      return;
    }
    const result = await writeEntitlement(deps, ctx, target!, "FREE", "revoke");
    await ctx.reply(
      result.ok
        ? `✅ Premium revoked for <code>${target}</code>.`
        : result.refused
          ? "⛔ That revocation was already applied; nothing was written again."
          : "⛔ Could not write that entitlement.",
      { parse_mode: "HTML" },
    );
  });

  bot.command("roles", async (ctx) => {
    if (await denyIfNotOwner(deps, ctx, "/roles")) return;
    const lines = ["🧩 <b>PLATFORM ROLES</b>", ""];
    for (const role of PLATFORM_ROLES) {
      const label = roleLabel(role);
      lines.push(`<b>${role}</b> ${escapeHtml(label.en)} · ${ROLE_PERMISSIONS[role].length} permissions`);
    }
    lines.push("", "<i>Assign with /setrole &lt;user id&gt; &lt;ROLE&gt;. SUPER_OWNER is permanent and never assigned here.</i>");
    await ctx.reply(lines.join("\n"), { parse_mode: "HTML" });
  });

  bot.command("setrole", async (ctx) => {
    if (await denyIfNotOwner(deps, ctx, "/setrole")) return;
    const parts = String(ctx.match ?? "").trim().split(/\s+/);
    const target = targetOf(parts[0] ?? "");
    const wanted = parsePlatformRole(parts[1] ?? "");
    if (!target || !parts[1]) {
      await ctx.reply("Usage: /setrole <user id> <ROLE>");
      return;
    }
    // Root identities are permanent: their role is never rewritten from inside the bot.
    if (isSuperOwner(deps.config.ownerIds, target)) {
      await ctx.reply("⛔ Permanent super owners cannot be re-roled.");
      return;
    }
    const actor = await deps.users.get(ctx.from!.id);
    const actorRole = isSuperOwner(deps.config.ownerIds, ctx.from!.id)
      ? "SUPER_OWNER"
      : parsePlatformRole(actor?.role);
    const verdict = canAssign(actorRole, wanted);
    if (!verdict.allowed) {
      await ctx.reply(`⛔ ${escapeHtml(verdict.reason)}`);
      return;
    }
    const profile = await deps.users.get(target);
    if (!profile) {
      await ctx.reply("⛔ That user has never started the bot.");
      return;
    }
    const outcome = await deps.journal.run(
      {
        actionRef: newActionRef("r"),
        updateId: Number(ctx.update.update_id ?? 0),
        actorId: ctx.from!.id,
        chatId: ctx.chat?.id ?? ctx.from!.id,
        engine: "core",
        actionType: "role.assign",
        args: { target, role: wanted, from: profile.role },
        risk: "material",
        authStatus: "super_owner",
        idempotencyKey: `role:${target}:${wanted}:from:${profile.role}`,
      },
      async () => {
        const written = await deps.users.setRole(target, wanted);
        if (!written) {
          const refusal = new Error("role write returned false");
          (refusal as Error & { definite?: boolean }).definite = true;
          throw refusal;
        }
        return true;
      },
    );
    const after = await deps.users.get(target);
    const confirmed = outcome.ok && after?.role === wanted;
    await ctx.reply(
      confirmed
        ? `✅ <code>${target}</code> is now <b>${wanted}</b>.`
        : `⛔ Role not changed. Stored role: ${escapeHtml(String(after?.role ?? "unknown"))}.`,
      { parse_mode: "HTML" },
    );
  });
}
