// NEXUS command surface: /menu, /cancel, /admin, /health and every inline button that
// the main menu renders.
//
// Authorization is decided here, on every press, from the environment allowlist and the
// chat the press arrived in. Callback data is treated as a screen name, never as proof
// of identity or permission.

import type { Composer, Context } from "grammy/web";
import { countRows } from "../lib/groupstats";
import type { AiMode, Language, UserProfile } from "../lib/users";
import { AI_MODES, LANGUAGES } from "../lib/users";
import { isOwner } from "../middleware/owner";
import { denyIfNotOwner } from "../ui/guard";
import type { BotDeps } from "../types";
import {
  closedScreen,
  deniedScreen,
  expiredScreen,
  healthScreen,
  mainScreen,
  ownerConsoleScreen,
  resolveNexusScreen,
  type NexusCounts,
  type NexusView,
  type Screen,
} from "../ui/nexus";

const STARTED_AT = Date.now();

const COUNT_CAP = 100;

function uptimeSeconds(): number {
  return Math.max(0, Math.floor((Date.now() - STARTED_AT) / 1000));
}

/**
 * Reads every number the interface shows. All reads are bounded and never throw.
 * The registry count is opt-in because it is the only read that can page through
 * hundreds of records, and the main menu does not display it.
 */
/**
 * Menu numbers are display-only, so they are cached for 45 seconds per isolate.
 * Seven bounded reads per menu render would otherwise cost more of the entity_list
 * budget than the update claim itself, and a busy menu button would starve real
 * group traffic. Nothing here is ever used for authorization or for a statistic that
 * is presented as exact history.
 */
export const COUNTS_TTL_MS = 45_000;
const countsCache = new Map<string, { at: number; counts: NexusCounts }>();

/** Test hook: forget cached numbers so a suite can assert on fresh reads. */
export function resetCountsCache(): void {
  countsCache.clear();
}

export async function collectCounts(
  deps: BotDeps,
  includeUsers = false,
): Promise<NexusCounts> {
  const cacheKey = includeUsers ? "with-users" : "summary";
  const cached = countsCache.get(cacheKey);
  const now = Date.now();
  if (cached && now - cached.at <= COUNTS_TTL_MS) return cached.counts;

  const [groups, channels, routes, warnings, moderation, filterEvents] = await Promise.all([
    deps.groups.listGroups(COUNT_CAP),
    deps.channels.list(COUNT_CAP),
    deps.forwardRoutes.all(COUNT_CAP),
    countRows(deps.statsClients.warnings, { state: "active" }, COUNT_CAP),
    countRows(deps.statsClients.moderationEvents, {}, COUNT_CAP),
    countRows(deps.statsClients.filterEvents, {}, COUNT_CAP),
  ]);
  const users = includeUsers ? await deps.users.count(500) : { value: 0, exact: false };
  const counts: NexusCounts = {
    groups: groups.length,
    channels: channels.length,
    routes: routes.length,
    warnings: warnings.value,
    moderationEvents: moderation.value,
    filterEvents: filterEvents.value,
    registeredUsers: users.value,
    usersExact: users.exact,
  };
  countsCache.set(cacheKey, { at: now, counts });
  return counts;
}

/** Registers or refreshes the account, then assembles the screen context. */
async function buildView(
  deps: BotDeps,
  ctx: Context,
  command?: string,
  includeUsers = false,
): Promise<NexusView | null> {
  const from = ctx.from;
  if (!from) return null;
  const owner = isOwner(deps, from.id);
  const user: UserProfile | null = await deps.users.upsert({
    userId: from.id,
    username: from.username ?? "",
    firstName: from.first_name ?? "",
    languageCode: from.language_code ?? "",
    isOwner: owner,
    command,
  });
  if (!user) return null;
  const counts = await collectCounts(deps, includeUsers);
  return {
    user,
    isOwner: owner,
    botUsername: ctx.me?.username ?? "ItzGCMbot",
    build: deps.build,
    counts,
    ownerCount: deps.config.ownerIds.length,
  };
}

/** Renders a screen into the current chat, or edits the message a button came from. */
async function paint(
  ctx: Context,
  screen: Screen,
  mode: "reply" | "edit",
): Promise<void> {
  const markup = screen.keyboard
    ? { reply_markup: screen.keyboard }
    : { reply_markup: { inline_keyboard: [] } };
  if (mode === "edit") {
    try {
      await ctx.editMessageText(screen.text, { parse_mode: "HTML", ...markup });
      return;
    } catch {
      // "message is not modified" and deleted messages both land here; a fresh reply
      // is the honest fallback, and it never duplicates an action because screens are
      // read-only until a module acts.
    }
  }
  await ctx.reply(screen.text, { parse_mode: "HTML", ...markup }).catch(() => undefined);
}

function privateChatOf(ctx: Context): { chatId: number | null; chatType: string | null } {
  const message = ctx.callbackQuery?.message;
  if (message) return { chatId: message.chat.id, chatType: message.chat.type };
  return { chatId: ctx.chat?.id ?? null, chatType: ctx.chat?.type ?? null };
}

/** Opens the main menu in a private chat; in a group it only points at the private chat. */
export async function openMainMenu(
  deps: BotDeps,
  ctx: Context,
  command = "menu",
): Promise<void> {
  if (ctx.chat?.type !== "private") {
    const username = ctx.me?.username ?? "ItzGCMbot";
    await ctx
      .reply(`The control center is private. Open it here: https://t.me/${username}`)
      .catch(() => undefined);
    return;
  }
  const view = await buildView(deps, ctx, command);
  if (!view) {
    await ctx
      .reply("Your account could not be registered: storage is unavailable. Try again shortly.")
      .catch(() => undefined);
    return;
  }
  await paint(ctx, mainScreen(view), "reply");
}

export function registerNexusCommands(bot: Composer<Context>, deps: BotDeps): void {
  bot.command("menu", async (ctx) => {
    await openMainMenu(deps, ctx, "menu");
  });

  bot.command("cancel", async (ctx) => {
    const userId = ctx.from?.id;
    if (!userId) return;
    if (ctx.chat?.type !== "private") {
      await ctx.reply("Send /cancel in a private chat with the bot.").catch(() => undefined);
      return;
    }
    const cleared = await deps.users.clearState(userId);
    void deps.systemEvents({
      kind: "user",
      actorId: userId,
      chatId: ctx.chat?.id ?? null,
      action: "cancel",
      outcome: "allowed",
      detail: cleared ? "state cleared" : "no pending state",
    });
    await ctx
      .reply(
        cleared
          ? "✅ Cancelled. Nothing is pending. Send /menu to continue."
          : "Nothing was pending. Send /menu to continue.",
      )
      .catch(() => undefined);
  });

  bot.command("admin", async (ctx) => {
    if (await denyIfNotOwner(deps, ctx, "/admin")) return;
    const userId = ctx.from?.id;
    if (ctx.chat?.type !== "private") {
      const username = ctx.me?.username ?? "ItzGCMbot";
      await ctx
        .reply(`The owner console is private: https://t.me/${username}`)
        .catch(() => undefined);
      return;
    }
    const view = await buildView(deps, ctx, "admin", true);
    if (!view) {
      await ctx.reply("Owner console unavailable: storage is down. Nothing was changed.").catch(
        () => undefined,
      );
      return;
    }
    void deps.systemEvents({
      kind: "owner",
      actorId: userId ?? null,
      chatId: ctx.chat?.id ?? null,
      action: "admin.open",
      outcome: "allowed",
    });
    await paint(ctx, ownerConsoleScreen(view), "reply");
  });

  bot.command("health", async (ctx) => {
    if (await denyIfNotOwner(deps, ctx, "/health")) return;
    const userId = ctx.from?.id;
    const view = await buildView(deps, ctx, "health", true);
    if (!view) {
      await ctx.reply("Health check unavailable: storage is down.").catch(() => undefined);
      return;
    }

    // A real getMe call, so the report distinguishes "configured" from "accepted by
    // Telegram". A rejected token is reported as such and never hidden.
    let botIdentity: Parameters<typeof healthScreen>[0]["botIdentity"];
    try {
      const me = await ctx.api.getMe();
      botIdentity = { ok: true, username: me.username ?? "unknown", id: me.id };
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      botIdentity = { ok: false, reason: reason.slice(0, 90) };
    }

    const missing: string[] = [];
    if (!deps.config.botToken) missing.push("TELEGRAM_BOT_TOKEN");
    if (!deps.config.webhookSecret) missing.push("TELEGRAM_WEBHOOK_SECRET");
    if (deps.config.ownerIds.length === 0) missing.push("TELEGRAM_OWNER_IDS");

    // Real community state, read from the two stores the bot already keeps.
    let communities = { total: 0, active: 0, disconnected: 0, missingPermissions: 0 };
    try {
      const [groups, channels] = await Promise.all([
        deps.groups.listGroups(50),
        deps.channels.list(50),
      ]);
      const rows = [
        ...groups.map((g) => ({ status: g.status, ok: g.permissionsOk })),
        ...channels.map((c) => ({ status: c.status, ok: c.permissionsOk })),
      ];
      communities = {
        total: rows.length,
        active: rows.filter((r) => r.status === "active").length,
        disconnected: rows.filter((r) => r.status !== "active").length,
        missingPermissions: rows.filter((r) => r.ok === false).length,
      };
    } catch {
      // Absent data stays absent: the screen says so instead of showing zeroes as fact.
    }

    await paint(
      ctx,
      healthScreen({
        view,
        botIdentity,
        uptimeSeconds: uptimeSeconds(),
        missingConfig: missing,
        communities,
        runtime: { ...deps.counters },
      }),
      "reply",
    );
  });

  // Every NEXUS button. Registered before the group panel's catch-all so the main menu
  // works for ordinary users while panel callbacks stay owner-only.
  bot.callbackQuery(/^nx:/, async (ctx) => {
    await ctx.answerCallbackQuery().catch(() => undefined);

    const data = ctx.callbackQuery?.data ?? "";
    const from = ctx.from;
    const { chatId, chatType } = privateChatOf(ctx);

    // The menu belongs to one person in one private chat. Anything else is refused,
    // including a forwarded message whose button someone else taps.
    if (!from || chatType !== "private" || chatId !== from.id) {
      await ctx
        .reply("🔒 This menu belongs to another chat. Send /menu to open your own.")
        .catch(() => undefined);
      return;
    }

    const needsUsers = data === "nx:m:owner" || data === "nx:m:ins";
    const view = await buildView(deps, ctx, undefined, needsUsers);
    if (!view) {
      await ctx
        .reply("Menu unavailable: storage is down. Nothing was changed.")
        .catch(() => undefined);
      return;
    }

    // Owner console is gated on the allowlist, never on the callback data.
    if (data === "nx:m:owner" && !view.isOwner) {
      await paint(ctx, deniedScreen(view), "edit");
      return;
    }

    if (data.startsWith("nx:lang:")) {
      const language = data.slice(8) as Language;
      if (!LANGUAGES.includes(language)) {
        await paint(ctx, expiredScreen(view), "edit");
        return;
      }
      const saved = await deps.users.setPreference(from.id, { language });
      if (!saved) {
        await paint(ctx, { text: "⚠️ Language could not be saved. Storage is unavailable." }, "edit");
        return;
      }
      await paint(ctx, resolveNexusScreen({ ...view, user: saved }, data) ?? expiredScreen(view), "edit");
      return;
    }

    if (data.startsWith("nx:am:")) {
      const mode = data.slice(6) as AiMode;
      if (!AI_MODES.includes(mode)) {
        await paint(ctx, expiredScreen(view), "edit");
        return;
      }
      const saved = await deps.users.setPreference(from.id, { aiMode: mode });
      if (!saved) {
        await paint(ctx, { text: "⚠️ AI mode could not be saved. Storage is unavailable." }, "edit");
        return;
      }
      await paint(ctx, resolveNexusScreen({ ...view, user: saved }, data) ?? expiredScreen(view), "edit");
      return;
    }

    if (data === "nx:close") {
      await paint(ctx, closedScreen(view), "edit");
      return;
    }

    const screen = resolveNexusScreen(view, data);
    await paint(ctx, screen ?? expiredScreen(view), "edit");
  });
}
