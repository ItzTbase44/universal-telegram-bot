// src/middleware/audit.ts
async function safeAudit(deps, event) {
  try {
    await deps.audit(event);
  } catch (error) {
    deps.log.warn("audit sink failed", { error: String(error), action: event.action });
  }
}
function buildEvent(deps, input) {
  return { ...input, at: (/* @__PURE__ */ new Date()).toISOString() };
}

// src/middleware/owner.ts
function isOwner(deps, userId) {
  return userId !== void 0 && deps.config.ownerIds.includes(userId);
}

// src/ui/guard.ts
async function denyIfNotOwner(deps, ctx, label) {
  if (isOwner(deps, ctx.from?.id)) return false;
  await ctx.reply("\u{1F512} This command is restricted to the bot owner.").catch(() => void 0);
  void deps.moderationAudit({
    chatId: ctx.chat?.id ?? null,
    actorId: ctx.from?.id ?? null,
    targetId: null,
    action: `denied:${label}`,
    outcome: "denied",
    dryRun: true,
    reason: "not owner"
  });
  return true;
}
function escapeHtml(value) {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

// src/lib/journal.ts
function newActionRef(prefix, now = Date.now(), random = Math.random()) {
  const time = now.toString(36).slice(-6);
  const noise = Math.floor(random * 46656).toString(36).padStart(3, "0");
  return `${prefix}${time}${noise}`.slice(0, 16);
}

// src/lib/rbac.ts
var PLATFORM_ROLES = [
  "SUPER_OWNER",
  "GLOBAL_OWNER",
  "GLOBAL_ADMIN",
  "SECURITY_ADMIN",
  "AUTOMATION_ADMIN",
  "CONTENT_ADMIN",
  "SUPPORT_ADMIN",
  "COMMUNITY_ADMIN",
  "PREMIUM_USER",
  "STANDARD_USER",
  "SUSPENDED_USER"
];
var ROLE_ALIASES = {
  REGISTERED_USER: "STANDARD_USER",
  RESTRICTED_USER: "SUSPENDED_USER",
  USER: "STANDARD_USER"
};
var ALL = [
  "owners.manage",
  "admins.manage",
  "roles.manage",
  "entitlements.manage",
  "communities.manage",
  "guard.manage",
  "relay.manage",
  "gate.manage",
  "flow.manage",
  "studio.publish",
  "vault.manage",
  "support.manage",
  "insight.view",
  "ai.use",
  "journal.view",
  "system.health"
];
var ROLE_PERMISSIONS = {
  SUPER_OWNER: ALL,
  GLOBAL_OWNER: ALL.filter((permission) => permission !== "owners.manage"),
  GLOBAL_ADMIN: ["admins.manage", "roles.manage", "communities.manage", "guard.manage", "relay.manage", "gate.manage", "flow.manage", "studio.publish", "vault.manage", "support.manage", "insight.view", "ai.use", "journal.view", "system.health"],
  SECURITY_ADMIN: ["guard.manage", "gate.manage", "journal.view", "system.health"],
  AUTOMATION_ADMIN: ["relay.manage", "flow.manage", "journal.view", "system.health"],
  CONTENT_ADMIN: ["studio.publish", "vault.manage", "journal.view"],
  SUPPORT_ADMIN: ["support.manage", "insight.view"],
  COMMUNITY_ADMIN: ["communities.manage", "gate.manage", "insight.view"],
  PREMIUM_USER: ["ai.use", "insight.view"],
  STANDARD_USER: [],
  SUSPENDED_USER: []
};
var RANK = {
  SUPER_OWNER: 100,
  GLOBAL_OWNER: 80,
  GLOBAL_ADMIN: 60,
  SECURITY_ADMIN: 50,
  AUTOMATION_ADMIN: 50,
  CONTENT_ADMIN: 50,
  SUPPORT_ADMIN: 50,
  COMMUNITY_ADMIN: 40,
  PREMIUM_USER: 20,
  STANDARD_USER: 10,
  SUSPENDED_USER: 0
};
function isPlatformRole(value) {
  return typeof value === "string" && PLATFORM_ROLES.includes(value);
}
function parsePlatformRole(value) {
  const raw = String(value ?? "").trim().toUpperCase();
  if (isPlatformRole(raw)) return raw;
  return ROLE_ALIASES[raw] ?? "STANDARD_USER";
}
function roleRank(role) {
  return RANK[role];
}
function can(role, permission) {
  if (role === "SUSPENDED_USER") return false;
  return ROLE_PERMISSIONS[role].includes(permission);
}
function isAssignable(role) {
  return role !== "SUPER_OWNER";
}
function canAssign(actorRole, targetRole) {
  if (actorRole === "SUSPENDED_USER") return { allowed: false, reason: "a suspended account cannot assign roles" };
  if (!isAssignable(targetRole)) return { allowed: false, reason: "SUPER_OWNER is permanent and cannot be assigned here" };
  if (targetRole === "GLOBAL_OWNER" && actorRole !== "SUPER_OWNER") {
    return { allowed: false, reason: "only a permanent super owner may create a delegated owner" };
  }
  if (roleRank(actorRole) < roleRank(targetRole)) {
    return { allowed: false, reason: "that role is above your own authority" };
  }
  if (!can(actorRole, "roles.manage")) return { allowed: false, reason: "you cannot manage roles" };
  return { allowed: true, reason: "" };
}
function roleLabel(role) {
  const labels = {
    SUPER_OWNER: ["Permanent super owner", "\u09B8\u09CD\u09A5\u09BE\u09AF\u09BC\u09C0 \u09B8\u09C1\u09AA\u09BE\u09B0 \u0993\u09A8\u09BE\u09B0", "\u0627\u0644\u0645\u0627\u0644\u0643 \u0627\u0644\u0623\u0639\u0644\u0649 \u0627\u0644\u062F\u0627\u0626\u0645"],
    GLOBAL_OWNER: ["Delegated owner", "\u09AA\u09CD\u09B0\u09A4\u09BF\u09A8\u09BF\u09A7\u09BF \u0993\u09A8\u09BE\u09B0", "\u0645\u0627\u0644\u0643 \u0645\u0641\u0648\u0651\u0636"],
    GLOBAL_ADMIN: ["Global administrator", "\u0997\u09CD\u09B2\u09CB\u09AC\u09BE\u09B2 \u0985\u09CD\u09AF\u09BE\u09A1\u09AE\u09BF\u09A8", "\u0645\u062F\u064A\u0631 \u0639\u0627\u0645"],
    SECURITY_ADMIN: ["Security administrator", "\u09A8\u09BF\u09B0\u09BE\u09AA\u09A4\u09CD\u09A4\u09BE \u0985\u09CD\u09AF\u09BE\u09A1\u09AE\u09BF\u09A8", "\u0645\u062F\u064A\u0631 \u0623\u0645\u0646"],
    AUTOMATION_ADMIN: ["Automation administrator", "\u0985\u099F\u09CB\u09AE\u09C7\u09B6\u09A8 \u0985\u09CD\u09AF\u09BE\u09A1\u09AE\u09BF\u09A8", "\u0645\u062F\u064A\u0631 \u0623\u062A\u0645\u062A\u0629"],
    CONTENT_ADMIN: ["Content administrator", "\u0995\u09A8\u099F\u09C7\u09A8\u09CD\u099F \u0985\u09CD\u09AF\u09BE\u09A1\u09AE\u09BF\u09A8", "\u0645\u062F\u064A\u0631 \u0645\u062D\u062A\u0648\u0649"],
    SUPPORT_ADMIN: ["Support administrator", "\u09B8\u09BE\u09AA\u09CB\u09B0\u09CD\u099F \u0985\u09CD\u09AF\u09BE\u09A1\u09AE\u09BF\u09A8", "\u0645\u062F\u064A\u0631 \u062F\u0639\u0645"],
    COMMUNITY_ADMIN: ["Community administrator", "\u0995\u09AE\u09BF\u0989\u09A8\u09BF\u099F\u09BF \u0985\u09CD\u09AF\u09BE\u09A1\u09AE\u09BF\u09A8", "\u0645\u062F\u064A\u0631 \u0645\u062C\u062A\u0645\u0639"],
    PREMIUM_USER: ["Premium user", "\u09AA\u09CD\u09B0\u09BF\u09AE\u09BF\u09AF\u09BC\u09BE\u09AE \u09AC\u09CD\u09AF\u09AC\u09B9\u09BE\u09B0\u0995\u09BE\u09B0\u09C0", "\u0645\u0633\u062A\u062E\u062F\u0645 \u0645\u0645\u064A\u0632"],
    STANDARD_USER: ["Standard user", "\u09B8\u09BE\u09A7\u09BE\u09B0\u09A3 \u09AC\u09CD\u09AF\u09AC\u09B9\u09BE\u09B0\u0995\u09BE\u09B0\u09C0", "\u0645\u0633\u062A\u062E\u062F\u0645 \u0639\u0627\u062F\u064A"],
    SUSPENDED_USER: ["Suspended", "\u09B8\u09CD\u09A5\u0997\u09BF\u09A4", "\u0645\u0648\u0642\u0648\u0641"]
  };
  const [en, bn, ar] = labels[role];
  return { en, bn, ar };
}

// src/lib/superowners.ts
var LIFETIME_PLAN = "LIFETIME_PREMIUM";
var PERMANENT_ROOTS = [8435391488, 9052925280];
function permanentRoots(configured) {
  const merged = /* @__PURE__ */ new Set();
  for (const id of configured) merged.add(Number(id));
  for (const id of PERMANENT_ROOTS) merged.add(id);
  return [...merged];
}
var OWNER_ENTITLEMENTS = {
  plan: LIFETIME_PLAN,
  premium: true,
  lifetime: true,
  internalBilling: "none",
  expiresAt: null,
  limits: {
    communities: Number.POSITIVE_INFINITY,
    forwardRules: Number.POSITIVE_INFINITY,
    automationRules: Number.POSITIVE_INFINITY,
    aiRequestsPerDay: Number.POSITIVE_INFINITY,
    files: Number.POSITIVE_INFINITY
  }
};
function isSuperOwner(ownerIds, userId) {
  if (userId == null) return false;
  return ownerIds.includes(Number(userId));
}
function entitlementsFor(ownerIds, userId) {
  return isSuperOwner(ownerIds, userId) ? OWNER_ENTITLEMENTS : null;
}
function protectRoot(ownerIds, actorId, targetId, action) {
  if (!isSuperOwner(ownerIds, actorId)) {
    return { allowed: false, reason: "only a permanent super owner may do this" };
  }
  const target = targetId == null ? null : Number(targetId);
  if (target != null && isSuperOwner(ownerIds, target)) {
    if (action === "remove" || action === "suspend" || action === "demote" || action === "revoke") {
      return {
        allowed: false,
        reason: "permanent super owners cannot be removed, suspended, demoted or revoked from inside the bot"
      };
    }
    return { allowed: true, reason: "root identity may hold entitlements" };
  }
  if (target == null || !Number.isFinite(target) || target <= 0) {
    return { allowed: false, reason: "a valid Telegram user id is required" };
  }
  return { allowed: true, reason: "delegated target" };
}
function forbidSelfAction(actorId, targetId) {
  if (actorId != null && targetId != null && Number(actorId) === Number(targetId)) {
    return { allowed: false, reason: "you cannot change your own role or entitlement" };
  }
  return { allowed: true, reason: "distinct target" };
}
function ownerRoster(ownerIds) {
  return ownerIds.map((userId) => ({
    userId: Number(userId),
    permanent: true,
    authority: "FULL",
    plan: LIFETIME_PLAN,
    phone: "not stored"
  }));
}

// src/commands/owners.ts
function targetOf(text) {
  const value = Number(String(text ?? "").trim().split(/\s+/)[0]);
  return Number.isFinite(value) && value > 0 ? value : null;
}
async function writeEntitlement(deps, ctx, target, plan, kind) {
  let outcome;
  try {
    outcome = await deps.journal.run(
      {
        actionRef: newActionRef("p"),
        updateId: Number(ctx.update.update_id ?? 0),
        actorId: ctx.from.id,
        // The journal row needs a real chat: a null chat id fails entity validation and the
        // intent would never be persisted.
        chatId: ctx.chat?.id ?? ctx.from.id,
        engine: "core",
        actionType: kind === "grant" ? "entitlement.grant" : "entitlement.revoke",
        args: { target, plan },
        risk: "material",
        authStatus: "super_owner",
        idempotencyKey: `entitlement:${kind}:${target}:${plan}`
      },
      async () => {
        const written = await deps.users.setPlan(target, plan);
        if (!written) {
          const refusal = new Error("entitlement write returned false");
          refusal.definite = true;
          throw refusal;
        }
        return true;
      }
    );
  } catch (error) {
    await deps.systemEvents({
      kind: "system",
      actorId: ctx.from?.id ?? null,
      chatId: ctx.chat?.id ?? null,
      action: "entitlement.error",
      outcome: "error",
      detail: String(error).slice(0, 200)
    });
    outcome = { ok: false, state: "FAILED", error: String(error) };
  }
  if (!outcome.ok && outcome.state !== "REFUSED") {
    const direct = await deps.users.setPlan(target, plan);
    await deps.systemEvents({
      kind: "system",
      actorId: ctx.from?.id ?? null,
      chatId: ctx.chat?.id ?? null,
      action: "entitlement.journal_degraded",
      outcome: direct ? "allowed" : "error",
      detail: `${kind} ${plan} applied without a journal row`
    });
    return { ok: direct, refused: false };
  }
  if (outcome.state === "REFUSED") {
    const current = await deps.users.get(target);
    if (current && current.plan !== plan) {
      const applied = await deps.users.setPlan(target, plan);
      await deps.systemEvents({
        kind: "system",
        actorId: ctx.from?.id ?? null,
        chatId: ctx.chat?.id ?? null,
        action: "entitlement.reconciled",
        outcome: applied ? "allowed" : "error",
        detail: `${plan} applied over ${current.plan}`
      });
      return { ok: applied, refused: false };
    }
    return { ok: true, refused: true };
  }
  return { ok: outcome.ok, refused: false };
}
function registerOwnerManagement(bot, deps) {
  bot.command("owners", async (ctx) => {
    if (await denyIfNotOwner(deps, ctx, "/owners")) return;
    const roster = ownerRoster(deps.config.ownerIds);
    const lines = [
      "\u{1F451} <b>PERMANENT SUPER OWNERS</b>",
      "",
      ...roster.map(
        (row, index) => `<b>${index + 1}.</b> <code>${row.userId}</code> \xB7 ${row.authority} \xB7 ${row.plan}`
      ),
      "",
      "<i>Both roots hold equal authority. Neither is subordinate.</i>",
      "<i>Phone numbers are contact metadata only and are not stored or shown.</i>",
      "<i>Root identities cannot be removed, suspended, demoted or revoked from inside the bot.</i>"
    ];
    await ctx.reply(lines.join("\n"), { parse_mode: "HTML" });
  });
  bot.command("addowner", async (ctx) => {
    if (await denyIfNotOwner(deps, ctx, "/addowner")) return;
    const target = targetOf(ctx.match);
    const verdict = protectRoot(permanentRoots(deps.config.ownerIds), ctx.from.id, target, "delegate");
    const self = forbidSelfAction(ctx.from.id, target);
    if (!verdict.allowed || !self.allowed) {
      await ctx.reply(`\u26D4 ${escapeHtml(verdict.allowed ? self.reason : verdict.reason)}`);
      return;
    }
    const outcome = await deps.journal.run(
      {
        actionRef: newActionRef("o"),
        updateId: ctx.update.update_id ?? null,
        actorId: ctx.from.id,
        chatId: ctx.chat?.id ?? null,
        engine: "core",
        actionType: "owner.delegate",
        args: { target, role: "GLOBAL_OWNER" },
        risk: "material",
        authStatus: "super_owner",
        idempotencyKey: `owner:delegate:${target}`
      },
      async () => {
        const profile = await deps.users.get(target);
        if (!profile) {
          const refusal = new Error("that user has never started the bot");
          refusal.definite = true;
          throw refusal;
        }
        const ok = await deps.users.setRole(target, "GLOBAL_OWNER");
        if (!ok) throw new Error("role write failed");
        return { target };
      }
    );
    if (!outcome.ok) {
      await ctx.reply(`\u26D4 Delegation failed: ${escapeHtml(outcome.error)}`);
      return;
    }
    await safeAudit(
      deps,
      buildEvent(deps, {
        actorId: ctx.from.id,
        actorUsername: ctx.from?.username ?? null,
        chatId: ctx.chat?.id ?? null,
        chatType: "private",
        action: "owner.delegate",
        outcome: "allowed",
        detail: `delegated ${target}`
      })
    );
    await ctx.reply(`\u2705 <code>${target}</code> is now a delegated global owner.`, {
      parse_mode: "HTML"
    });
  });
  bot.command("removeowner", async (ctx) => {
    if (await denyIfNotOwner(deps, ctx, "/removeowner")) return;
    const target = targetOf(ctx.match);
    const verdict = protectRoot(permanentRoots(deps.config.ownerIds), ctx.from.id, target, "remove");
    if (!verdict.allowed) {
      await ctx.reply(`\u26D4 ${escapeHtml(verdict.reason)}`);
      return;
    }
    const outcome = await deps.journal.run(
      {
        actionRef: newActionRef("o"),
        updateId: ctx.update.update_id ?? null,
        actorId: ctx.from.id,
        chatId: ctx.chat?.id ?? null,
        engine: "core",
        actionType: "owner.revoke",
        args: { target },
        risk: "material",
        authStatus: "super_owner",
        idempotencyKey: `owner:revoke:${target}`
      },
      async () => {
        const ok = await deps.users.setRole(target, "STANDARD_USER");
        if (!ok) throw new Error("role write failed");
        return { target };
      }
    );
    if (!outcome.ok) {
      await ctx.reply(`\u26D4 Removal failed: ${escapeHtml(outcome.error)}`);
      return;
    }
    await ctx.reply(`\u2705 <code>${target}</code> is no longer a delegated owner.`, {
      parse_mode: "HTML"
    });
  });
  bot.command("premium", async (ctx) => {
    if (await denyIfNotOwner(deps, ctx, "/premium")) return;
    const entitlements = entitlementsFor(permanentRoots(deps.config.ownerIds), ctx.from.id);
    if (!entitlements) {
      await ctx.reply("\u{1F48E} No internal entitlement on this account.");
      return;
    }
    await ctx.reply(
      [
        "\u{1F48E} <b>LIFETIME PREMIUM</b>",
        "",
        `plan <code>${entitlements.plan}</code> \xB7 expires <b>never</b>`,
        "internal billing <b>none</b>",
        "communities, rules, automation, AI and files: <b>unlimited at the subscription layer</b>",
        "",
        "<i>Telegram API limits and provider limits still apply.</i>"
      ].join("\n"),
      { parse_mode: "HTML" }
    );
  });
  bot.command("grantpremium", async (ctx) => {
    if (await denyIfNotOwner(deps, ctx, "/grantpremium")) return;
    const target = targetOf(ctx.match);
    const verdict = protectRoot(permanentRoots(deps.config.ownerIds), ctx.from.id, target, "grant");
    if (!verdict.allowed) {
      await ctx.reply(`\u26D4 ${escapeHtml(verdict.reason)}`);
      return;
    }
    const result = await writeEntitlement(deps, ctx, target, "LIFETIME_PREMIUM", "grant");
    const after = await deps.users.get(target);
    const confirmed = result.ok && after?.plan === "LIFETIME_PREMIUM";
    await ctx.reply(
      confirmed ? `\u2705 Lifetime premium granted to <code>${target}</code>.` : result.refused ? "\u26D4 That entitlement was already granted; nothing was written again." : `\u26D4 Not granted. Stored plan: ${escapeHtml(String(after?.plan ?? "unknown"))}.`,
      { parse_mode: "HTML" }
    );
  });
  bot.command("revokepremium", async (ctx) => {
    if (await denyIfNotOwner(deps, ctx, "/revokepremium")) return;
    const target = targetOf(ctx.match);
    const verdict = protectRoot(permanentRoots(deps.config.ownerIds), ctx.from.id, target, "revoke");
    if (!verdict.allowed) {
      await ctx.reply(`\u26D4 ${escapeHtml(verdict.reason)}`);
      return;
    }
    const result = await writeEntitlement(deps, ctx, target, "FREE", "revoke");
    await ctx.reply(
      result.ok ? `\u2705 Premium revoked for <code>${target}</code>.` : result.refused ? "\u26D4 That revocation was already applied; nothing was written again." : "\u26D4 Could not write that entitlement.",
      { parse_mode: "HTML" }
    );
  });
  bot.command("roles", async (ctx) => {
    if (await denyIfNotOwner(deps, ctx, "/roles")) return;
    const lines = ["\u{1F9E9} <b>PLATFORM ROLES</b>", ""];
    for (const role of PLATFORM_ROLES) {
      const label = roleLabel(role);
      lines.push(`<b>${role}</b> ${escapeHtml(label.en)} \xB7 ${ROLE_PERMISSIONS[role].length} permissions`);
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
    if (isSuperOwner(deps.config.ownerIds, target)) {
      await ctx.reply("\u26D4 Permanent super owners cannot be re-roled.");
      return;
    }
    const actor = await deps.users.get(ctx.from.id);
    const actorRole = isSuperOwner(deps.config.ownerIds, ctx.from.id) ? "SUPER_OWNER" : parsePlatformRole(actor?.role);
    const verdict = canAssign(actorRole, wanted);
    if (!verdict.allowed) {
      await ctx.reply(`\u26D4 ${escapeHtml(verdict.reason)}`);
      return;
    }
    const profile = await deps.users.get(target);
    if (!profile) {
      await ctx.reply("\u26D4 That user has never started the bot.");
      return;
    }
    const outcome = await deps.journal.run(
      {
        actionRef: newActionRef("r"),
        updateId: Number(ctx.update.update_id ?? 0),
        actorId: ctx.from.id,
        chatId: ctx.chat?.id ?? ctx.from.id,
        engine: "core",
        actionType: "role.assign",
        args: { target, role: wanted, from: profile.role },
        risk: "material",
        authStatus: "super_owner",
        idempotencyKey: `role:${target}:${wanted}:from:${profile.role}`
      },
      async () => {
        const written = await deps.users.setRole(target, wanted);
        if (!written) {
          const refusal = new Error("role write returned false");
          refusal.definite = true;
          throw refusal;
        }
        return true;
      }
    );
    const after = await deps.users.get(target);
    const confirmed = outcome.ok && after?.role === wanted;
    await ctx.reply(
      confirmed ? `\u2705 <code>${target}</code> is now <b>${wanted}</b>.` : `\u26D4 Role not changed. Stored role: ${escapeHtml(String(after?.role ?? "unknown"))}.`,
      { parse_mode: "HTML" }
    );
  });
}
export {
  registerOwnerManagement
};
