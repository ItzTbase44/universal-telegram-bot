// Base44 backend function entry point.
// Telegram calls this URL on every update, so it must answer fast, reject anything
// without the webhook secret, and claim each update durably before doing any work.
import { createClientFromRequest } from "@base44/sdk";
// Re-exported so the integration suite can exercise the real encryption, not a copy of it.
export { keyStatus, openInvite, revealInvite, sealInvite, storeInvite } from "../lib/invite-crypto";
import { MembershipEvidence } from "../modules/guard/evidence";
import type { EvidenceClient } from "../modules/guard/evidence";
import { SecurityModeStore } from "../modules/guard/mode";
import { ShieldStore } from "../lib/shield-store";
import type { ShieldClient } from "../lib/shield-store";
import type { StudioClient } from "../lib/studio";
import type { TicketClient } from "../lib/support";
import type { VaultClient } from "../lib/vault";
import type { FlowClient } from "../lib/flow";
import type { RowClient } from "../lib/insight";
import { JoinRequestStore } from "../lib/gate";
import type { GateClient } from "../lib/gate";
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
  createJournal,
  EMPTY_COUNTS,
  type JournalRow,
  type JournalStore,
} from "../lib/journal";
import type { TopicRow } from "../lib/topics";
import { applyCommandSync, planHash } from "../lib/commands";
import { shouldSync } from "../lib/command-sync";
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
/** The command menu is pushed once per instance at most, never per update. */
let menuSynced = false;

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
  journal: null as unknown as BotDeps["journal"],
  shieldStore: null as unknown as BotDeps["shieldStore"],
  studio: null as unknown as BotDeps["studio"],
  support: null as unknown as BotDeps["support"],
  vault: null as unknown as BotDeps["vault"],
  flow: null as unknown as BotDeps["flow"],
  flowRuns: null as unknown as BotDeps["flowRuns"],
  flowDrafts: null as unknown as BotDeps["flowDrafts"],
  analytics: null as unknown as BotDeps["analytics"],
  topics: null as unknown as BotDeps["topics"],
  commandSync: null as unknown as BotDeps["commandSync"],
  templateStore: null as unknown as BotDeps["templateStore"],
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
  membership: null as unknown as MembershipEvidence,
  securityModes: null as unknown as SecurityModeStore,
  gate: null as unknown as JoinRequestStore,
  systemEventsRead: async () => [],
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
  deps.shieldStore = new ShieldStore(entities.TelegramShieldState as unknown as ShieldClient);
  deps.studio = entities.TelegramStudioPost as unknown as StudioClient;
  deps.support = entities.TelegramSupportTicket as unknown as TicketClient;
  deps.vault = entities.TelegramVaultFile as unknown as VaultClient;
  deps.flow = entities.TelegramFlowWorkflow as unknown as FlowClient;
  deps.flowRuns = entities.TelegramFlowRun as unknown as FlowClient;
  deps.flowDrafts = entities.TelegramFlowDraft as unknown as FlowClient;
  deps.aiConversations = entities.TelegramAiConversation as unknown as BotDeps["aiConversations"];
  deps.aiProposals = entities.TelegramAiProposal as unknown as BotDeps["aiProposals"];
  deps.inviteLinks = entities.TelegramInviteLink as unknown as BotDeps["inviteLinks"];

  // Base44 Native AI. The client is rebuilt from this request so the platform keeps its own
  // authentication; no external key is involved and no endpoint is hand-rolled.
  deps.nativeAi = async ({ prompt, schema, system, timeoutMs = 20000 }) => {
    const started = Date.now();
    try {
      const serviceRole = createClientFromRequest(request).asServiceRole as unknown as {
        integrations?: { Core?: { InvokeLLM?: (args: Record<string, unknown>) => Promise<unknown> } };
      };
      const core = serviceRole?.integrations?.Core;
      if (typeof core?.InvokeLLM !== "function") {
        return { ok: false, text: "", json: null, latencyMs: Date.now() - started, error: "InvokeLLM is not exposed on asServiceRole", errorKind: "unsupported" as const };
      }
      const args: Record<string, unknown> = { prompt: system ? `${system}\n\n${prompt}` : prompt };
      if (schema) args.response_json_schema = schema;
      const timeout = new Promise<never>((_, reject) => setTimeout(() => reject(new Error("native_ai_timeout")), Math.min(Math.max(timeoutMs, 1000), 30000)));
      const raw = await Promise.race([core.InvokeLLM(args), timeout]);
      const latencyMs = Date.now() - started;
      let parsed: unknown = raw;
      let text = typeof raw === "string" ? raw : "";
      if (typeof raw === "string") {
        try {
          parsed = JSON.parse(raw);
        } catch {
          parsed = null;
        }
      } else if (raw && typeof raw === "object") {
        text = JSON.stringify(raw);
      }
      const plain = typeof parsed === "object" && parsed !== null && typeof (parsed as { text?: unknown }).text === "string"
        ? String((parsed as { text: string }).text)
        : text;
      return { ok: true, text: plain, json: parsed, latencyMs, error: "", errorKind: "none" as const };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      const kind = /timeout/i.test(message)
        ? "timeout" as const
        : /auth|unauthor|401|403/i.test(message)
          ? "auth" as const
          : /network|fetch|connect/i.test(message)
            ? "network" as const
            : "provider_error" as const;
      log.warn("native ai call failed", { error: message.slice(0, 200), kind });
      return { ok: false, text: "", json: null, latencyMs: Date.now() - started, error: message.slice(0, 300), errorKind: kind };
    }
  };
  deps.analytics = {
    groups: entities.TelegramGroup as unknown as RowClient,
    channels: entities.TelegramChannel as unknown as RowClient,
    shield: entities.TelegramShieldState as unknown as RowClient,
    spam: entities.TelegramSpamEvent as unknown as RowClient,
    moderation: entities.TelegramModerationEvent as unknown as RowClient,
    forward: entities.TelegramForwardEvent as unknown as RowClient,
    journal: entities.TelegramActionExecution as unknown as RowClient,
    support: entities.TelegramSupportTicket as unknown as RowClient,
    vault: entities.TelegramVaultFile as unknown as RowClient,
    studio: entities.TelegramStudioPost as unknown as RowClient,
    joinRequests: entities.TelegramJoinRequest as unknown as RowClient,
    configHistory: entities.TelegramCommunityConfigVersion as unknown as RowClient,
    warnings: entities.TelegramWarning as unknown as RowClient,
  };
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
      version: group.configVersion,
    });
  };
  deps.configVersions = new ConfigVersionRepository(
    entities.TelegramCommunityConfigVersion as unknown as never,
  );

  // ---- Action journal -------------------------------------------------------
  const journalClient = entities.TelegramActionExecution as unknown as {
    create: (row: Record<string, unknown>) => Promise<Record<string, unknown>>;
    update: (id: string, patch: Record<string, unknown>) => Promise<unknown>;
    filter: (q: Record<string, unknown>, o?: Record<string, unknown>) => Promise<{ items?: Record<string, unknown>[] }>;
    list: (o?: Record<string, unknown>) => Promise<{ items?: Record<string, unknown>[] }>;
  };
  const toJournalRow = (row: Record<string, unknown>): JournalRow => ({
    id: String(row.id ?? ""),
    actionRef: String(row.action_ref ?? ""),
    updateId: row.update_id === undefined || row.update_id === null ? null : Number(row.update_id),
    actorId: row.actor_id === undefined || row.actor_id === null ? null : Number(row.actor_id),
    chatId: row.chat_id === undefined || row.chat_id === null ? null : Number(row.chat_id),
    engine: String(row.engine ?? ""),
    actionType: String(row.action_type ?? ""),
    argsJson: String(row.args_json ?? ""),
    risk: (String(row.risk ?? "material") as JournalRow["risk"]),
    authStatus: String(row.auth_status ?? ""),
    idempotencyKey: String(row.idempotency_key ?? ""),
    state: (String(row.state ?? "PENDING") as JournalRow["state"]),
    recoveryStatus: String(row.recovery_status ?? ""),
    error: String(row.error ?? ""),
    resultJson: String(row.result_json ?? ""),
    createdAt: String(row.created_at ?? ""),
    executingAt: String(row.executing_at ?? ""),
    completedAt: String(row.completed_at ?? ""),
  });
  const journalStore: JournalStore = {
    create: async (row) => {
      try {
        const saved = await journalClient.create({
          action_ref: row.actionRef,
          update_id: row.updateId,
          actor_id: row.actorId,
          chat_id: row.chatId,
          engine: row.engine,
          action_type: row.actionType,
          args_json: row.argsJson,
          risk: row.risk,
          auth_status: row.authStatus,
          idempotency_key: row.idempotencyKey,
          state: row.state,
          recovery_status: "",
          error: "",
          result_json: "",
          created_at: row.createdAt,
          executing_at: "",
          completed_at: "",
          expires_at: new Date(Date.now() + 180 * 24 * 60 * 60 * 1000).toISOString(),
        });
        return { id: String(saved.id ?? ""), actionRef: row.actionRef };
      } catch (error) {
        deps.log.warn("journal create failed", { action: row.actionType, error: String(error).slice(0, 120) });
        return null;
      }
    },
    update: async (id, patch) => {
      try {
        const body: Record<string, unknown> = {};
        if (patch.state !== undefined) body.state = patch.state;
        if (patch.error !== undefined) body.error = patch.error;
        if (patch.resultJson !== undefined) body.result_json = patch.resultJson;
        if (patch.executingAt !== undefined) body.executing_at = patch.executingAt;
        if (patch.completedAt !== undefined) body.completed_at = patch.completedAt;
        if (patch.recoveryStatus !== undefined) body.recovery_status = patch.recoveryStatus;
        await journalClient.update(id, body);
        return true;
      } catch {
        return false;
      }
    },
    byRef: async (actionRef) => {
      try {
        const page = await journalClient.filter({ action_ref: actionRef }, { limit: 1 });
        const row = (page.items ?? [])[0];
        return row ? toJournalRow(row) : null;
      } catch {
        return null;
      }
    },
    byIdempotency: async (key) => {
      try {
        const page = await journalClient.filter({ idempotency_key: key }, { limit: 5 });
        const rows = (page.items ?? []).map(toJournalRow);
        const order: Record<string, number> = { UNCERTAIN: 0, EXECUTING: 0, COMPLETED: 1, PENDING: 2, AUTHORIZED: 2, FAILED: 3, CANCELLED: 4 };
        rows.sort((a, b) => (order[a.state] ?? 9) - (order[b.state] ?? 9));
        return rows[0] ?? null;
      } catch {
        return null;
      }
    },
    recent: async (limit) => {
      try {
        const page = await journalClient.list({ limit, sort: "-created_date" });
        return (page.items ?? []).map(toJournalRow);
      } catch {
        return [];
      }
    },
    byState: async (state, limit) => {
      try {
        const page = await journalClient.filter({ state }, { limit, sort: "-created_date" });
        return (page.items ?? []).map(toJournalRow);
      } catch {
        return [];
      }
    },
    counts: async () => {
      const states: JournalRow["state"][] = ["PENDING", "AUTHORIZED", "EXECUTING", "COMPLETED", "FAILED", "UNCERTAIN", "CANCELLED"];
      const counts = { ...EMPTY_COUNTS };
      const pages = await Promise.all(
        states.map(async (state) => {
          try {
            const page = await journalClient.filter({ state }, { limit: 500 });
            return { state, n: (page.items ?? []).length };
          } catch {
            return { state, n: 0 };
          }
        }),
      );
      for (const entry of pages) counts[entry.state] = entry.n;
      return counts;
    },
  };
  deps.journal = createJournal(journalStore);

  // ---- Forum topics ---------------------------------------------------------
  const topicClient = entities.TelegramForumTopic as unknown as {
    create: (row: Record<string, unknown>) => Promise<unknown>;
    update: (id: string, patch: Record<string, unknown>) => Promise<unknown>;
    filter: (q: Record<string, unknown>, o?: Record<string, unknown>) => Promise<{ items?: Record<string, unknown>[] }>;
  };
  const toTopicRow = (row: Record<string, unknown>): TopicRow => ({
    chatId: Number(row.chat_id ?? 0),
    threadId: Number(row.thread_id ?? 0),
    name: String(row.name ?? ""),
    status: String(row.status ?? "open") as TopicRow["status"],
    createdBy: Number(row.created_by ?? 0),
    at: String(row.at ?? ""),
  });
  deps.topics = {
    record: async (row) => {
      try {
        const existing = await topicClient.filter({ chat_id: row.chatId, thread_id: row.threadId }, { limit: 1 });
        const found = (existing.items ?? [])[0];
        const body = {
          chat_id: row.chatId,
          thread_id: row.threadId,
          name: row.name,
          status: row.status,
          created_by: row.createdBy,
          at: row.at,
          updated_at: new Date().toISOString(),
          expires_at: new Date(Date.now() + 365 * 24 * 60 * 60 * 1000).toISOString(),
        };
        if (found?.id) await topicClient.update(String(found.id), body);
        else await topicClient.create(body);
        return true;
      } catch {
        return false;
      }
    },
    setStatus: async (chatId, threadId, status) => {
      try {
        const existing = await topicClient.filter({ chat_id: chatId, thread_id: threadId }, { limit: 1 });
        const found = (existing.items ?? [])[0];
        if (!found?.id) return false;
        await topicClient.update(String(found.id), { status, updated_at: new Date().toISOString() });
        return true;
      } catch {
        return false;
      }
    },
    list: async (chatId, limit = 10) => {
      try {
        const page = await topicClient.filter({ chat_id: chatId }, { limit, sort: "-updated_at" });
        return (page.items ?? []).map(toTopicRow);
      } catch {
        return [];
      }
    },
    find: async (chatId, threadId) => {
      try {
        const page = await topicClient.filter({ chat_id: chatId, thread_id: threadId }, { limit: 1 });
        const row = (page.items ?? [])[0];
        return row ? toTopicRow(row) : null;
      } catch {
        return null;
      }
    },
  };

  // ---- Command sync stamp ---------------------------------------------------
  const syncClient = entities.TelegramCommandSyncState as unknown as {
    create: (row: Record<string, unknown>) => Promise<unknown>;
    list: (o?: Record<string, unknown>) => Promise<{ items?: Record<string, unknown>[] }>;
  };
  deps.commandSync = {
    last: async () => {
      try {
        const page = await syncClient.list({ limit: 1, sort: "-synced_at" });
        const row = (page.items ?? [])[0];
        if (!row) return null;
        return {
          scope: String(row.scope ?? ""),
          language: String(row.language ?? ""),
          commandCount: Number(row.command_count ?? 0),
          hash: String(row.hash ?? ""),
          syncedAt: String(row.synced_at ?? ""),
          ok: row.ok === true,
          detail: String(row.detail ?? ""),
        };
      } catch {
        return null;
      }
    },
    record: async (stamp) => {
      try {
        await syncClient.create({
          scope: stamp.scope,
          language: stamp.language,
          command_count: stamp.commandCount,
          hash: stamp.hash,
          synced_at: stamp.syncedAt,
          ok: stamp.ok,
          detail: stamp.detail,
          expires_at: new Date(Date.now() + 90 * 24 * 60 * 60 * 1000).toISOString(),
        });
        return true;
      } catch {
        return false;
      }
    },
  };

  // ---- Template activations -------------------------------------------------
  const templateClient = entities.TelegramCommunityTemplate as unknown as {
    create: (row: Record<string, unknown>) => Promise<unknown>;
    filter: (q: Record<string, unknown>, o?: Record<string, unknown>) => Promise<{ items?: Record<string, unknown>[] }>;
  };
  deps.templateStore = {
    record: async (row) => {
      try {
        await templateClient.create({
          key: row.key,
          name_en: row.key,
          applies_to: row.chatType === "channel" ? "channel" : "group",
          config_json: JSON.stringify({ chat_id: row.chatId, version: row.version, settings: row.settings, actor: row.actorId }),
          version: row.version,
          enabled: true,
          at: row.at,
          expires_at: new Date(Date.now() + 365 * 24 * 60 * 60 * 1000).toISOString(),
        });
        return true;
      } catch {
        return false;
      }
    },
    recent: async (chatId, limit = 5) => {
      try {
        const page = await templateClient.filter({ applies_to: "group" }, { limit: 25, sort: "-at" });
        return (page.items ?? [])
          .map((row) => {
            let parsed: { chat_id?: number; version?: number; settings?: number; actor?: number } = {};
            try {
              parsed = JSON.parse(String(row.config_json ?? "{}"));
            } catch {
              parsed = {};
            }
            return {
              key: String(row.key ?? ""),
              chatId: Number(parsed.chat_id ?? 0),
              chatType: String(row.applies_to ?? "group"),
              actorId: Number(parsed.actor ?? 0),
              version: Number(parsed.version ?? 0),
              settings: Number(parsed.settings ?? 0),
              at: String(row.at ?? ""),
            };
          })
          .filter((row) => row.chatId === chatId)
          .slice(0, limit);
      } catch {
        return [];
      }
    },
  };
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
  deps.membership = new MembershipEvidence(
    entities.TelegramSystemEvent as unknown as EvidenceClient,
    (entry) => deps.systemEvents(entry),
  );
  deps.securityModes = new SecurityModeStore(
    entities.TelegramSystemEvent as unknown as EvidenceClient,
    (entry) => deps.systemEvents(entry),
  );
  deps.gate = new JoinRequestStore(
    entities.TelegramSystemEvent as unknown as GateClient,
    (entry) => deps.systemEvents(entry),
  );
  deps.systemEventsRead = async ({ chatId, limit }) => {
    try {
      const page = await entities.TelegramSystemEvent.filter({ chat_id: chatId }, { limit, sort: "-at" });
      return (page?.items ?? []).map((row: Record<string, unknown>) => ({
        action: String(row.action ?? ""),
        at: String(row.at ?? ""),
        detail: String(row.detail ?? ""),
      }));
    } catch {
      return [];
    }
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

    // Deployment-time menu synchronization. It is guarded by a stored stamp so a warm
    // instance does not re-push, and it never blocks the update that triggered it.
    if (!menuSynced) {
      menuSynced = true;
      const activeBot = bot;
      void (async () => {
        try {
          const hash = planHash(deps.config.ownerIds);
          const stamp = await deps.commandSync.last();
          if (!shouldSync(stamp, hash)) return;
          const results = await applyCommandSync(activeBot.api as never, deps.config.ownerIds);
          const failed = results.filter((row) => !row.ok);
          await deps.commandSync.record({
            scope: "all",
            language: "all",
            commandCount: results.reduce((total, row) => total + row.count, 0),
            hash,
            syncedAt: new Date().toISOString(),
            ok: failed.length === 0,
            detail: failed.length === 0 ? `${results.length} targets` : `${failed.length} failed`,
          });
        } catch (error) {
          log.warn("command menu sync failed", { error: String(error).slice(0, 120) });
        }
      })();
    }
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
