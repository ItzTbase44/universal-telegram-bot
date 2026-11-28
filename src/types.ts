import type { Composer, Context } from "grammy/web";
import type { AppConfig } from "./config";
import type { Logger } from "./lib/logger";
import type { BuildInfo } from "./version";
import type { GroupRepository } from "./lib/groups";
import type { AuditRepository } from "./lib/audit-log";
import type { WarningRepository } from "./lib/warnings";

export type FeaturePhase = 1 | 2 | 3 | 4 | 5 | 6;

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

export type ModerationAuditSink = (entry: ModerationAuditEntry) => Promise<void>;

export interface BotDeps {
  config: AppConfig;
  audit: AuditSink;
  log: Logger;
  build: BuildInfo;
  /** Group configuration store. Rebound per request by the webhook entry. */
  groups: GroupRepository;
  /** Read access to the audit trail for the Activity Logs screen. */
  auditLog: AuditRepository;
  /** Event-sourced warning store. Rebound per request by the webhook entry. */
  warnings: WarningRepository;
  /** Durable moderation/config audit trail. Never receives secrets or message text. */
  moderationAudit: ModerationAuditSink;
}

export interface FeatureModule {
  key: string;
  name: string;
  phase: FeaturePhase;
  implemented: boolean;
  register: (bot: Composer<Context>, deps: BotDeps) => void;
}
