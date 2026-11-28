import type { Composer, Context } from "grammy/web";
import type { AppConfig } from "./config";
import type { Logger } from "./lib/logger";
import type { BuildInfo } from "./version";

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

export interface BotDeps {
  config: AppConfig;
  audit: AuditSink;
  log: Logger;
  build: BuildInfo;
}

export interface FeatureModule {
  key: string;
  name: string;
  phase: FeaturePhase;
  implemented: boolean;
  register: (bot: Composer<Context>, deps: BotDeps) => void;
}
