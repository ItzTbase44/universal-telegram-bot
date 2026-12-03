// Security operation mode per community.
//
// Stored as an append-only event rather than a schema column, so no migration is needed and the
// history of mode changes is kept. The newest record wins; an unreadable store falls back to
// DETECTION, which never acts.
import type { SystemEventSink } from "../../types";
import type { EvidenceClient } from "./evidence";

export type SecurityMode = "OFF" | "DETECTION" | "SHADOW" | "SUPERVISED" | "ENFORCEMENT";

export const SECURITY_MODES: SecurityMode[] = ["OFF", "DETECTION", "SHADOW", "SUPERVISED", "ENFORCEMENT"];

/** New and existing communities start here: assess and record, never act. */
export const DEFAULT_SECURITY_MODE: SecurityMode = "DETECTION";

export function parseSecurityMode(value: unknown): SecurityMode {
  const raw = String(value ?? "").trim().toUpperCase();
  return (SECURITY_MODES as string[]).includes(raw) ? (raw as SecurityMode) : DEFAULT_SECURITY_MODE;
}

export function modeDescription(mode: SecurityMode): string {
  switch (mode) {
    case "OFF":
      return "no assessment, no recording";
    case "DETECTION":
      return "observes and records incidents, takes no action";
    case "SHADOW":
      return "records the action it would have taken, executes nothing";
    case "SUPERVISED":
      return "prepares actions and waits for an administrator";
    case "ENFORCEMENT":
      return "executes explicitly enabled policies through the action journal";
  }
}

/** Only these modes may ever execute an automatic action. */
export function mayEnforce(mode: SecurityMode): boolean {
  return mode === "ENFORCEMENT";
}

export class SecurityModeStore {
  constructor(
    private readonly client: EvidenceClient,
    private readonly sink: SystemEventSink,
  ) {}

  async get(chatId: number): Promise<SecurityMode> {
    try {
      const page = await this.client.filter({ chat_id: chatId, action: "guard.mode" }, { limit: 5, sort: "-at" });
      const latest = (page?.items ?? [])[0];
      if (!latest) return DEFAULT_SECURITY_MODE;
      // The action is the marker the query filters on; the mode itself is in the detail field.
      return parseSecurityMode(latest.detail);
    } catch {
      // Unreadable configuration must not be read as permission to enforce.
      return DEFAULT_SECURITY_MODE;
    }
  }

  async set(chatId: number, mode: SecurityMode, actorId: number | null): Promise<boolean> {
    try {
      await this.sink({
        kind: "module",
        actorId,
        chatId,
        action: "guard.mode",
        outcome: "allowed",
        detail: mode,
      });
      return true;
    } catch {
      return false;
    }
  }
}
