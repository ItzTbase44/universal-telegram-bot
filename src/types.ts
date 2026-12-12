export interface RuntimeCounters {
  received: number;
  claimed: number;
  duplicates: number;
  ignored: number;
  refused: number;
  handlerFailures: number;
}

import type { Composer, Context } from "grammy/web";
import type { AppConfig } from "./config";
import type { Logger } from "./lib/logger";
import type { BuildInfo } from "./version";
import type { GroupRepository } from "./lib/groups";
import type { AuditRepository } from "./lib/audit-log";
import type { MembershipEvidence } from "./modules/guard/evidence";
import type { SecurityModeStore } from "./modules/guard/mode";
import type { JoinRequestStore } from "./lib/gate";
import type { WarningRepository } from "./lib/warnings";
import type { FilterRepository } from "./lib/filters";
import type { RestrictionRepository } from "./lib/restrictions";
import type { ModerationLogRepository } from "./lib/moderation-log";
import type { AppealRepository } from "./lib/appeals";
import type { WelcomeEventRepository } from "./lib/welcome-events";
import type { AdminRoleRepository } from "./lib/adminroles";
import type {
  CommunityAccessRepository,
  FavoriteRepository,
  ConfigVersionRepository,
} from "./lib/community-access";
import type { StatsClients } from "./lib/groupstats";
import type { ChannelRepository } from "./lib/channels";
import type { ChannelPostRepository } from "./lib/channel-posts";
import type { ForwardRouteRepository } from "./lib/forward-routes";
import type { ForwardEventRepository } from "./lib/forward-events";
import type { UserRepository } from "./lib/users";
import type { ActionJournal } from "./lib/journal";
import type { TopicRepository } from "./lib/topics";
import type { CommandSyncRepository } from "./lib/command-sync";
import type { TemplateStore } from "./lib/template-store";

export type FeaturePhase = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10;

export interface AuditEvent {
  actorId: number | null;
  actorUsername: string | null;
  chatId: number | null;
  chatType: string | null;
  action: string;
  outcome: "allowed" | "denied" | "error";
  detail?: string;
  at: string;
}

export type AuditSink = (event: AuditEvent) => Promise<void>;

export interface ModerationAuditEntry {
  chatId: number | null;
  actorId: number | null;
  targetId: number | null;
  action: string;
  outcome: "allowed" | "denied" | "error";
  dryRun: boolean;
  reason?: string;
}

export interface SpamEventRecord {
  chatId: number;
  userId: number;
  updateId: number;
  messageId: number;
  rule: string;
  mode: string;
  action: string;
  score: number;
  messageLength: number;
  messageHash: string;
  detail: string;
  rules: string[];
}

/** Append-only anti-spam detections. Never receives message text. */
export interface SpamEventSink {
  record: (entry: SpamEventRecord) => Promise<void>;
}

export interface FilterEventRecord {
  chatId: number;
  userId: number;
  updateId: number;
  messageId: number;
  ruleKind: string;
  ruleId: string | null;
  mode: string;
  action: string;
  score: number;
  messageLength: number;
  matchedHash: string;
}

/** Append-only filter detections. Never receives message text. */
export interface FilterEventSink {
  record: (entry: FilterEventRecord) => Promise<void>;
}

export type ModerationAuditSink = (entry: ModerationAuditEntry) => Promise<void>;

/** A privileged or lifecycle action, recorded for the audit trail. Never holds secrets. */
export interface SystemEventRecord {
  kind: "owner" | "user" | "system" | "module";
  actorId: number | null;
  chatId: number | null;
  action: string;
  outcome: "allowed" | "denied" | "error" | "info";
  detail?: string;
}

export type SystemEventSink = (entry: SystemEventRecord) => Promise<void>;

export interface NativeAiResult {
  ok: boolean;
  text: string;
  json: unknown;
  latencyMs: number;
  error: string;
  errorKind: "none" | "auth" | "timeout" | "network" | "provider_error" | "unsupported";
}

export interface NativeAiInvoker {
  (args: { prompt: string; schema?: Record<string, unknown>; system?: string; timeoutMs?: number }): Promise<NativeAiResult>;
}

export interface AiConversationClient {
  filter(query: Record<string, unknown>, options?: { limit?: number; sort?: string }): Promise<{ items?: Array<Record<string, unknown>> }>;
  create(data: Record<string, unknown>): Promise<Record<string, unknown>>;
  delete(id: string): Promise<unknown>;
  count?(query: Record<string, unknown>): Promise<number>;
}

export interface NativeAiResult {
  ok: boolean;
  text: string;
  json: unknown;
  latencyMs: number;
  error: string;
  errorKind: "none" | "auth" | "timeout" | "network" | "provider_error" | "unsupported";
}

/** Base44 Native AI. The entry rebinds this per request so the SDK keeps its request auth. */
export interface NativeAiInvoker {
  (args: { prompt: string; schema?: Record<string, unknown>; system?: string; timeoutMs?: number }): Promise<NativeAiResult>;
}

export interface AiConversationClient {
  filter(query: Record<string, unknown>, options?: { limit?: number; sort?: string }): Promise<{ items?: Array<Record<string, unknown>> }>;
  create(data: Record<string, unknown>): Promise<Record<string, unknown>>;
  delete(id: string): Promise<unknown>;
  count?(query: Record<string, unknown>): Promise<number>;
}

export interface BotDeps {
  config: AppConfig;
  audit: AuditSink;
  log: Logger;
  build: BuildInfo;
  /** Group configuration store. Rebound per request by the webhook entry. */
  groups: GroupRepository;
  /** Base44 Native AI, rebound per request. Absent only outside the webhook entry. */
  nativeAi?: NativeAiInvoker;
  /** Durable AI conversation store. */
  aiConversations?: AiConversationClient;
  /** Durable AI action proposals, confirmed and executed through the journal. */
  aiProposals?: import("./modules/ai/proposals").ProposalClient;
  /** Encrypted invite-link records. Absent or keyless means show-once only. */
  inviteLinks?: import("./lib/invite-crypto").InviteLinkClient;
  /** Read access to the audit trail for the Activity Logs screen. */
  auditLog: AuditRepository;
  /** Event-sourced warning store. Rebound per request by the webhook entry. */
  warnings: WarningRepository;
  /** Durable moderation/config audit trail. Never receives secrets or message text. */
  moderationAudit: ModerationAuditSink;
  /** Anti-spam detection log. */
  spamEvents: SpamEventSink;
  /** Per-group content filter rules. */
  filters: FilterRepository;
  /** Content filter detection log. */
  filterEvents: FilterEventSink;
  /** Active mutes and bans, for lifting and expiry recovery. */
  restrictions: RestrictionRepository;
  /** Moderation history and the idempotency guard. */
  moderationLog: ModerationLogRepository;
  /** Member appeals. */
  appeals: AppealRepository;
  /** Welcome and goodbye delivery log. */
  welcomeEvents: WelcomeEventRepository;
  /** Bot-side administrative roles, never a substitute for Telegram verification. */
  adminRoles: AdminRoleRepository;
  /** Durable action journal. Intent is written before every irreversible side effect. */
  journal: ActionJournal;
  /** Forum topics the bot created or saw. Telegram cannot list existing topics. */
  topics: TopicRepository;
  /** Last command-menu push, so the menu is not re-sent on every update. */
  commandSync: CommandSyncRepository;
  /** Which template was applied where. Templates themselves live in code. */
  templateStore: TemplateStore;
  /** Verified community administrators, favorites and configuration snapshots. */
  communityAccess: CommunityAccessRepository;
  favorites: FavoriteRepository;
  configVersions: ConfigVersionRepository;
  /** Per-isolate request counters. Live signal, never presented as history. */
  counters: RuntimeCounters;
  /** Bounded counters used by /groupstats. */
  statsClients: StatsClients;
  /** Channel configuration, isolated from group configuration. */
  channels: ChannelRepository;
  /** Channel post events with duplicate protection. */
  channelPosts: ChannelPostRepository;
  /** Forward routes, one independent object per source-destination pair. */
  forwardRoutes: ForwardRouteRepository;
  /** Forward delivery log and the duplicate gate. */
  forwardEvents: ForwardEventRepository;
  shieldStore: import("./lib/shield-store").ShieldStore;
  studio: import("./lib/studio").StudioClient;
  support: import("./lib/support").TicketClient;
  vault: import("./lib/vault").VaultClient;
  flow: import("./lib/flow").FlowClient;
  flowRuns: import("./lib/flow").FlowClient;
  flowDrafts: import("./lib/flow").FlowClient;
  analytics: import("./lib/insight").InsightSources;
  /** Persistent account registry and per-user preferences. */
  users: UserRepository;
  /** Audit trail for privileged and lifecycle actions. */
  systemEvents: SystemEventSink;
  /** Membership evidence observed by the bot. Anti-raid measures this, not a guess. */
  membership: MembershipEvidence;
  /** Per-community security mode, event-sourced so no schema change is needed. */
  securityModes: SecurityModeStore;
  /** Join requests, approval policy and invite validation. */
  gate: JoinRequestStore;
  /** Read-only view of system events for the guard incident list. */
  systemEventsRead: (query: { chatId: number; limit: number }) => Promise<
    Array<{ action: string; at: string; detail: string }>
  >;
}

export interface FeatureModule {
  key: string;
  name: string;
  phase: FeaturePhase;
  implemented: boolean;
  register: (bot: Composer<Context>, deps: BotDeps) => void;
}
