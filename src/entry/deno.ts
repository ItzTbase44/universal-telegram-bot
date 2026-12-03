// Base44 backend function entry point.
// Telegram calls this URL on every update, so it must answer fast, reject anything
// without the webhook secret, and claim each update durably before doing any work.
import { createClientFromRequest } from "@base44/sdk";
import { createBot } from "../bot";
import { loadConfig, missingConfig } from "../config";
import { createLogger } from "../lib/logger";
import { commandName, timingSafeEqual } from "../lib/telegram";
import { type EntityClient, UpdateClaimStore } from "../lib/updates";
import { GroupRepository, type GroupStoreClient } from "../lib/groups";
import { AuditRepository, type AuditClient } from "../lib/audit-log";
import { WarningRepository, type WarningStoreClient } from "../lib/warnings";
import { FilterRepository, type FilterStoreClient } from "../lib/filters";
import { RestrictionRepository, type RestrictionStoreClient } from "../lib/restrictions";
import { ModerationLogRepository, type ModerationLogClient } from "../lib/moderation-log";
import { AppealRepository, type AppealStoreClient } from "../lib/appeals";
import { WelcomeEventRepository, type WelcomeEventClient } from "../lib/welcome-events";
import { AdminRoleRepository, type AdminRoleClient } from "../lib/adminroles";
import { Limiter } from "../lib/concurrency";
import { dnaFromGroup } from "../lib/dna";
import {
  CommunityAccessRepository,
  ConfigVersionRepository,
  FavoriteRepository,
} from "../lib/community-access";
import type { CountClient, StatsClients } from "../lib/groupstats";
import { ChannelRepository, type ChannelStoreClient } from "../lib/channels";
import { ChannelPostRepository, type PostStoreClient } from "../lib/channel-posts";
import { ForwardRouteRepository, type RouteStoreClient } from "../lib/forward-routes";
import { ForwardEventRepository, type ForwardEventClient } from "../lib/forward-events";
import { UserRepository, type UserClient } from "../lib/users";
import type { AuditEvent, BotDeps } from "../types";
import { BUILD_INFO } from "../version";

const SERVICE = "universal-telegram-bot";
const log = createLogger("telegramWebhook");
const config = loadConfig();
const missing = missingConfig(config);

let bot: ReturnType<typeof createBot> | null = null;

// Audit trail lives in the TelegramUpdate entity written by the claim store.
// Console lines remain a secondary signal and never contain secrets.
const audit = async (event: AuditEvent): Promise<void> => {
  log.info("audit", { ...event });
};

// The group repository and audit sink are rebound per request because the entity
// client is built from the request. Every request in an isolate uses an equivalent
// service-role client for this app, so a concurrent rebind cannot change what a
// handler is permitted to read or write.
/**
 * Per-isolate request counters. They are a live signal, not a durable statistic: a cold
 * start resets them, and they are never presented as history.
 */
const counters = {
  received: 0,
  claimed: 0,
  duplicates: 0,
  ignored: 0,
  refused: 0,
  handlerFailures: 0,
};
let lastOverloadAlertAt = 0;
const OVERLOAD_ALERT_INTERVAL_MS = 10 * 60_000;

/**
 * Per-isolate handler cap and deadline. Eight concurrent handlers keep a burst inside
 * the database budget instead of turning every request into a refusal, and 25 seconds
 * is below the platform's request ceiling, so a stuck Telegram call becomes a recorded
 * failure rather than a killed request with a live-looking claim.
 */
const handlerLimiter = new Limiter({ max: 8, queueMs: 4_000, timeoutMs: 25_000 });

const deps: BotDeps = {
  config,
  audit,
  log,
  build: BUILD_INFO,
  groups: null as unknown as GroupRepository,
  auditLog: null as unknown as AuditRepository,
  warnings: null as unknown as WarningRepository,
  spamEvents: { record: async () => {} },
  filters: null as unknown as FilterRepository,
  filterEvents: { record: async () => {} },
  restrictions: null as unknown as RestrictionRepository,
  moderationLog: null as unknown as ModerationLogRepository,
  appeals: null as unknown as AppealRepository,
  welcomeEvents: null as unknown as WelcomeEventRepository,
  adminRoles: null as unknown as AdminRoleRepository,
  communityAccess: null as unknown as CommunityAccessRepository,
  favorites: null as unknown as FavoriteRepository,
  configVersions: null as unknown as ConfigVersionRepository,
  counters,
  statsClients: null as unknown as StatsClients,
  channels: null as unknown as ChannelRepository,
  channelPosts: null as unknown as ChannelPostRepository,
  forwardRoutes: null as unknown as ForwardRouteRepository,
  forwardEvents: null as unknown as ForwardEventRepository,
  users: null as unknown as UserRepository,
  systemEvents: async () => undefined,
  moderationAudit: async () => undefined,
};

function bindRequestEntities(request: Request): void {
  const entities = createClientFromRequest(request).asServiceRole.entities as Record<string, any>;
  deps.groups = new GroupRepository(entities.TelegramGroup as unknown as GroupStoreClient);
  deps.auditLog = new AuditRepository(
    entities.TelegramModerationAudit as unknown as AuditClient,
  );
  deps.warnings = new WarningRepository(
    entities.TelegramWarning as unknown as WarningStoreClient,
  );
  deps.filters = new FilterRepository(
    entities.TelegramFilterRule as unknown as FilterStoreClient,
  );
  deps.restrictions = new RestrictionRepository(
    entities.TelegramRestriction as unknown as RestrictionStoreClient,
  );
  deps.moderationLog = new ModerationLogRepository(
    entities.TelegramModerationEvent as unknown as ModerationLogClient,
  );
  deps.forwardRoutes = new ForwardRouteRepository(
    entities.TelegramForwardRoute as unknown as RouteStoreClient,
  );
  deps.forwardEvents = new ForwardEventRepository(
    entities.TelegramForwardEvent as unknown as ForwardEventClient,
  );
  deps.users = new UserRepository(entities.TelegramUser as unknown as UserClient);
  deps.channels = new ChannelRepository(
    entities.TelegramChannel as unknown as ChannelStoreClient,
  );
  deps.channelPosts = new ChannelPostRepository(
    entities.TelegramChannelPostEvent as unknown as PostStoreClient,
  );
  deps.adminRoles = new AdminRoleRepository(
    entities.TelegramAdminRole as unknown as AdminRoleClient,
  );
  deps.communityAccess = new CommunityAccessRepository(
    entities.TelegramAdminRole as unknown as never,
  );
  deps.favorites = new FavoriteRepository(
    entities.TelegramCommunityFavorite as unknown as never,
  );
  // Every committed configuration change writes one DNA snapshot.
  deps.groups.onConfigChange = async (group, actorId) => {
    await deps.configVersions.record({
      chatId: group.chatId,
      config: dnaFromGroup(group as unknown as Record<string, unknown>) as Record<string, unknown>,
      changedBy: actorId,
      reason: "settings_change",
    });
  };
  deps.configVersions = new ConfigVersionRepository(
    entities.TelegramCommunityConfigVersion as unknown as never,
  );
  deps.statsClients = {
    moderationEvents: entities.TelegramModerationEvent as unknown as CountClient,
    warnings: entities.TelegramWarning as unknown as CountClient,
    filterEvents: entities.TelegramFilterEvent as unknown as CountClient,
    welcomeEvents: entities.TelegramWelcomeEvent as unknown as CountClient,
  };
  deps.welcomeEvents = new WelcomeEventRepository(
    entities.TelegramWelcomeEvent as unknown as WelcomeEventClient,
  );
  deps.appeals = new AppealRepository(
    entities.TelegramAppeal as unknown as AppealStoreClient,
  );
  deps.filterEvents = {
    record: async (entry) => {
      try {
        await entities.TelegramFilterEvent.create({
          chat_id: entry.chatId,
          user_id: entry.userId,
          update_id: entry.updateId,
          message_id: entry.messageId,
          rule_kind: entry.ruleKind,
          rule_id: entry.ruleId,
          mode: entry.mode,
          action: entry.action,
          score: entry.score,
          message_length: entry.messageLength,
          matched_hash: entry.matchedHash,
          at: new Date().toISOString(),
          expires_at: new Date(Date.now() + 90 * 24 * 60 * 60 * 1000).toISOString(),
        });
      } catch (error) {
        deps.log.warn("filter event write failed", {
          rule_kind: entry.ruleKind,
          error: String(error).slice(0, 120),
        });
      }
    },
  };
  deps.spamEvents = {
    record: async (entry) => {
      try {
        await entities.TelegramSpamEvent.create({
          chat_id: entry.chatId,
          user_id: entry.userId,
          update_id: entry.updateId,
          message_id: entry.messageId,
          rule: entry.rule,
          mode: entry.mode,
          action: entry.action,
          score: entry.score,
          message_length: entry.messageLength,
          message_hash: entry.messageHash,
          at: new Date().toISOString(),
          expires_at: new Date(Date.now() + 90 * 24 * 60 * 60 * 1000).toISOString(),
        });
      } catch (error) {
        deps.log.warn("spam event write failed", {
          rule: entry.rule,
          error: String(error).slice(0, 120),
        });
      }
    },
  };
  deps.systemEvents = async (entry) => {
    try {
      await entities.TelegramSystemEvent.create({
        kind: entry.kind,
        actor_id: entry.actorId,
        chat_id: entry.chatId,
        action: entry.action.slice(0, 80),
        outcome: entry.outcome,
        detail: (entry.detail ?? "").slice(0, 200),
        at: new Date().toISOString(),
        expires_at: new Date(Date.now() + 180 * 24 * 60 * 60 * 1000).toISOString(),
      });
    } catch (error) {
      log.warn("system event write failed", {
        action: entry.action,
        error: String(error).slice(0, 120),
      });
    }
  };
  deps.moderationAudit = async (entry) => {
    try {
      await entities.TelegramModerationAudit.create({
        chat_id: entry.chatId,
        actor_id: entry.actorId,
        target_id: entry.targetId,
        action: entry.action,
        outcome: entry.outcome,
        dry_run: entry.dryRun,
        reason: (entry.reason ?? "").slice(0, 200),
        at: new Date().toISOString(),
        expires_at: new Date(Date.now() + 90 * 24 * 60 * 60 * 1000).toISOString(),
      });
    } catch (error) {
      log.warn("moderation audit write failed", {
        action: entry.action,
        error: String(error).slice(0, 120),
      });
    }
  };
}



/** Tells the owner once per ten minutes that the bot is refusing updates. */
async function alertOverload(reason: string, record?: () => Promise<unknown>): Promise<void> {
  if (record) {
    // Best effort: the store that is rate limited may reject this too, and that must
    // not change the response or throw inside the handler.
    void record().catch(() => undefined);
  }
  const now = Date.now();
  if (now - lastOverloadAlertAt < OVERLOAD_ALERT_INTERVAL_MS) return;
  lastOverloadAlertAt = now;
  const text =
    "⚠️ IT'z GCM overload\n" +
    "The bot is refusing updates because the database is rate limited.\n" +
    "Nothing was half-processed; Telegram will retry these updates.\n" +
    `Reason: ${reason.slice(0, 120)}`;
  for (const ownerId of config.ownerIds) {
    try {
      await fetch(`https://api.telegram.org/bot${config.botToken}/sendMessage`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ chat_id: ownerId, text }),
      });
    } catch {
      // An alert that cannot be delivered must not change the response.
    }
  }
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

interface UpdateMeta {
  chatId: number | null;
  chatType: string | null;
  actorId: number | null;
  kind: string;
  command: string | null;
  /** True only for a message or edited message written by another bot. */
  botAuthor: boolean;
}

function readUpdateMeta(update: Record<string, unknown>): UpdateMeta {
  const message = (update.message ??
    update.edited_message ??
    update.channel_post ??
    (update.callback_query as Record<string, unknown> | undefined)?.message) as
    | Record<string, unknown>
    | undefined;
  const chat = message?.chat as Record<string, unknown> | undefined;
  const callback = update.callback_query as Record<string, unknown> | undefined;
  const from = (callback?.from ?? message?.from) as Record<string, unknown> | undefined;
  const text = typeof message?.text === "string" ? message.text : undefined;

  const kind = update.message
    ? "message"
    : update.edited_message
      ? "edited_message"
      : update.channel_post
        ? "channel_post"
        : update.callback_query
          ? "callback_query"
          : update.chat_member
            ? "chat_member"
            : update.my_chat_member
              ? "my_chat_member"
              : "other";

  return {
    chatId: typeof chat?.id === "number" ? chat.id : null,
    chatType: typeof chat?.type === "string" ? chat.type : null,
    actorId: typeof from?.id === "number" ? from.id : null,
    kind,
    command: text ? commandName(text) : null,
    botAuthor:
      (Boolean(update.message) || Boolean(update.edited_message)) &&
      from?.is_bot === true,
  };
}

Deno.serve(async (req) => {
  if (req.method === "GET") {
    return json({
      ok: missing.length === 0,
      service: SERVICE,
      build: BUILD_INFO,
      source_hash: BUILD_INFO.sourceHash,
      runtime: config.runtime,
      owners_configured: config.ownerIds.length,
      dedupe: "durable_entity_claim",
      counters: { ...counters },
      missing,
    });
  }

  if (req.method !== "POST") {
    return json({ ok: false, error: "method_not_allowed" }, 405);
  }

  if (!config.webhookSecret) {
    log.error("webhook secret is not configured, refusing updates");
    return json({ ok: false, error: "webhook_secret_not_configured" }, 503);
  }

  const provided = req.headers.get("x-telegram-bot-api-secret-token");
  if (!timingSafeEqual(provided, config.webhookSecret)) {
    log.warn("rejected update with a bad secret header");
    return json({ ok: false, error: "unauthorized" }, 401);
  }

  let update: Record<string, unknown>;
  try {
    update = (await req.json()) as Record<string, unknown>;
  } catch {
    return json({ ok: false, error: "invalid_json" }, 400);
  }

  counters.received += 1;
  const updateId = typeof update.update_id === "number" ? update.update_id : null;
  if (updateId === null) {
    return json({ ok: false, error: "missing_update_id" }, 400);
  }

  const meta = readUpdateMeta(update);

  // A bot-authored message in a private chat can never cause an effect: antispam and
  // filters skip bot authors, forwarding only reads group and supergroup chats, and no
  // other module reacts to a private message. Answering without a claim costs zero
  // entity calls. Group chats keep the full claim, because a forward route may
  // legitimately relay a bot's post.
  if (meta.botAuthor && meta.chatType === "private") {
    counters.ignored += 1;
    return json({ ok: true, ignored: true, reason: "bot_author", update_id: updateId });
  }

  // Durable claim. Never in-memory: the entity is the only source of truth.
  const claimToken = crypto.randomUUID();
  const store = new UpdateClaimStore(
    createClientFromRequest(req).asServiceRole.entities.TelegramUpdate as unknown as EntityClient,
  );
  const claim = await store.claim({
    updateId,
    claimToken,
    chatId: meta.chatId,
    chatType: meta.chatType,
    actorId: meta.actorId,
    updateKind: meta.kind,
    command: meta.command,
  });

  if (claim.outcome === "unavailable") {
    counters.refused += 1;
    void alertOverload(String(claim.reason ?? "claim_store_unavailable"), () =>
      deps.systemEvents({
        kind: "system",
        actorId: null,
        chatId: null,
        action: "claim_store_unavailable",
        outcome: "denied",
        detail: String(claim.reason ?? "").slice(0, 200),
      }),
    );
    // Fail closed: processing without a durable claim would risk a duplicate send.
    log.error("claim store unavailable, refusing update", { update_id: updateId, reason: claim.reason });
    return json({ ok: false, error: "claim_store_unavailable", reason: claim.reason }, 503);
  }

  if (claim.outcome === "duplicate") {
    counters.duplicates += 1;
    return json({ ok: true, duplicate: true, update_id: updateId, reason: claim.reason, bulk_used: claim.bulkUsed });
  }

  bindRequestEntities(req);

  if (!bot) {
    if (!config.botToken) {
      await store.release(claim.recordId ?? "");
      log.error("bot token is not configured, refusing updates");
      return json({ ok: false, error: "bot_token_not_configured" }, 503);
    }
    bot = createBot(deps);
  }

  if (!bot.isInited()) {
    try {
      await bot.init();
    } catch (error) {
      // Release so the Telegram retry can claim it again.
      await store.release(claim.recordId ?? "");
      log.error("bot init failed, released claim", { error: String(error), update_id: updateId });
      return json({ ok: false, error: "bot_init_failed" }, 503);
    }
  }

  try {
    const ready = bot;
    const outcome = await handlerLimiter.run(() => ready.handleUpdate(update as never));
    if (!outcome.ok) {
      // No retry either way: a timed-out handler may already have acted, and Telegram
      // redelivering it would repeat that action.
      counters.refused += 1;
      const reason = outcome.reason === "timeout" ? "handler_timeout" : "instance_overloaded";
      await store.finish(claim.recordId ?? "", "failed", `${reason} after ${outcome.elapsedMs}ms`);
      log.error("handler not completed", { reason, elapsedMs: outcome.elapsedMs, update_id: updateId });
      return json({ ok: true, handled: false, reason, update_id: updateId });
    }
    counters.claimed += 1;
    await store.finish(claim.recordId ?? "", "done");
    return json({ ok: true, claimed: true, update_id: updateId, attempts: claim.attempts, bulk_used: claim.bulkUsed });
  } catch (error) {
    // Acknowledged on purpose: a 5xx would make Telegram redeliver a broken update.
    counters.handlerFailures += 1;
    await store.finish(claim.recordId ?? "", "failed", String(error));
    log.error("handleUpdate threw, acknowledging", { error: String(error), update_id: updateId });
    return json({ ok: true, handled: false, update_id: updateId });
  }
});
