// Persistent user registry and per-user preferences.
//
// One record per Telegram account. Nothing stored here is trusted for authorization:
// the environment allowlist stays the only source of GLOBAL_OWNER, and the stored role
// is reconciled against it on every upsert. A stored role can therefore never be used
// to escalate, and a removed owner loses the role on their next interaction.

import { PLATFORM_ROLES, parsePlatformRole, type PlatformRole } from "./rbac";
export type { PlatformRole };
export const ROLES: PlatformRole[] = [...PLATFORM_ROLES];
export type AiMode = "assistant" | "copilot" | "autopilot" | "shadow";
export type Plan = "FREE" | "PRO" | "BUSINESS" | "ENTERPRISE" | "LIFETIME_PREMIUM";
export type Language = "en" | "bn" | "ar";
export type AccountStatus = "active" | "suspended";

export const AI_MODES: AiMode[] = ["assistant", "copilot", "autopilot", "shadow"];
export const PLANS: Plan[] = ["FREE", "PRO", "BUSINESS", "ENTERPRISE", "LIFETIME_PREMIUM"];
export const LANGUAGES: Language[] = ["en", "bn", "ar"];
export const LEGACY_ROLES: PlatformRole[] = ["GLOBAL_OWNER", "STANDARD_USER", "SUSPENDED_USER"];

/** A conversation state older than this is treated as abandoned and ignored. */
export const USER_STATE_TTL_MS = 15 * 60 * 1000;
/** last_seen_at is written at most this often, so menu taps do not cost a write each. */
const LAST_SEEN_WRITE_MS = 10 * 60 * 1000;

export interface UserProfile {
  /** Entity record id, needed for updates. Empty string when the record is unsaved. */
  id: string;
  userId: number;
  username: string;
  firstName: string;
  languageCode: string;
  language: Language;
  role: PlatformRole;
  aiMode: AiMode;
  plan: Plan;
  status: AccountStatus;
  registeredAt: string;
  lastSeenAt: string;
  lastCommand: string;
  state: string;
  stateExpiresAt: string;
  consentAt: string;
}

export interface UserClient {
  create(data: Record<string, unknown>): Promise<Record<string, unknown>>;
  filter(
    query: Record<string, unknown>,
    options?: { limit?: number },
  ): Promise<{ items?: Array<Record<string, unknown>> }>;
  update(id: string, data: Record<string, unknown>): Promise<unknown>;
}

function pick<T extends string>(allowed: readonly T[], value: unknown, fallback: T): T {
  const normalized = String(value ?? "").trim();
  const lower = normalized.toLowerCase();
  const match = allowed.find((item) => item.toLowerCase() === lower);
  return match ?? fallback;
}

export function parseAiMode(value: unknown): AiMode {
  return pick(AI_MODES, value, "assistant");
}

export function parsePlan(value: unknown): Plan {
  return pick(PLANS, value, "FREE");
}

export function parseLanguage(value: unknown): Language {
  return pick(LANGUAGES, value, "en");
}

/** First registration follows the Telegram locale, so a Bengali or Arabic user starts
 * in their own language instead of English. A manual choice is stored separately and is
 * never overwritten by later contacts. */
export function languageFromCode(value: unknown): Language {
  const code = String(value ?? "").trim().toLowerCase();
  if (code.startsWith("bn")) return "bn";
  if (code.startsWith("ar")) return "ar";
  return "en";
}

export function parseRole(value: unknown): PlatformRole {
  return parsePlatformRole(value);
}

export function parseStatus(value: unknown): AccountStatus {
  return String(value ?? "").trim().toLowerCase() === "suspended" ? "suspended" : "active";
}

/** Telegram ids are below 2^53, but a non-numeric or unsafe value must never be stored. */
export function toUserId(value: unknown): number | null {
  const parsed =
    typeof value === "number" ? value : Number.parseInt(String(value ?? "").trim(), 10);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null;
}

function text(value: unknown, max = 64): string {
  return typeof value === "string" ? value.slice(0, max) : "";
}

export function mapUser(record: Record<string, unknown>): UserProfile | null {
  const userId = toUserId(record.user_id);
  if (userId === null) return null;
  return {
    id: String(record.id ?? ""),
    userId,
    username: text(record.username, 64),
    firstName: text(record.first_name, 128),
    languageCode: text(record.language_code, 16),
    language: parseLanguage(record.language),
    role: parseRole(record.role),
    aiMode: parseAiMode(record.ai_mode),
    plan: parsePlan(record.plan),
    status: parseStatus(record.status),
    registeredAt: text(record.registered_at, 40),
    lastSeenAt: text(record.last_seen_at, 40),
    lastCommand: text(record.last_command, 40),
    state: text(record.state, 64),
    stateExpiresAt: text(record.state_expires_at, 40),
    consentAt: text(record.consent_at, 40),
  };
}

/** The role a stored record must have, given the live owner allowlist. */
export function reconcileRole(stored: PlatformRole, isOwner: boolean): PlatformRole {
  // The allowlist is authoritative for roots; everything else keeps its stored role.
  if (isOwner) return "SUPER_OWNER";
  if (stored === "SUPER_OWNER") return "STANDARD_USER";
  return stored;
}

export function isStateExpired(profile: UserProfile, now = Date.now()): boolean {
  if (!profile.state) return true;
  const at = Date.parse(profile.stateExpiresAt);
  return !Number.isFinite(at) || at <= now;
}

export interface UpsertInput {
  userId: number;
  username?: string;
  firstName?: string;
  languageCode?: string;
  isOwner: boolean;
  command?: string;
}

export class UserRepository {
  constructor(private readonly client: UserClient) {}

  async get(userId: number): Promise<UserProfile | null> {
    if (toUserId(userId) === null) return null;
    try {
      const page = await this.client.filter({ user_id: userId }, { limit: 1 });
      const record = page?.items?.[0];
      return record ? mapUser(record) : null;
    } catch {
      return null;
    }
  }

  /**
   * Registers the account on first contact and refreshes it afterwards. Writes only when
   * something actually changed, because every write is a metered entity call.
   */
  async upsert(input: UpsertInput): Promise<UserProfile | null> {
    if (toUserId(input.userId) === null) return null;
    const existing = await this.get(input.userId);
    const now = new Date().toISOString();

    if (existing) {
      const role = reconcileRole(existing.role, input.isOwner);
      const patch: Record<string, unknown> = {};
      if (input.username !== undefined && input.username !== existing.username) {
        patch.username = text(input.username, 64);
      }
      if (input.firstName !== undefined && input.firstName !== existing.firstName) {
        patch.first_name = text(input.firstName, 128);
      }
      if (input.languageCode !== undefined && input.languageCode !== existing.languageCode) {
        patch.language_code = text(input.languageCode, 16);
      }
      if (role !== existing.role) patch.role = role;
      const lastSeen = Date.parse(existing.lastSeenAt);
      if (!Number.isFinite(lastSeen) || Date.now() - lastSeen >= LAST_SEEN_WRITE_MS) {
        patch.last_seen_at = now;
      }
      const command = input.command?.slice(0, 40);
      if (command && command !== existing.lastCommand) patch.last_command = command;

      const merged: UserProfile = {
        ...existing,
        username: (patch.username as string | undefined) ?? existing.username,
        firstName: (patch.first_name as string | undefined) ?? existing.firstName,
        languageCode: (patch.language_code as string | undefined) ?? existing.languageCode,
        role,
        lastSeenAt: (patch.last_seen_at as string | undefined) ?? existing.lastSeenAt,
        lastCommand: command ?? existing.lastCommand,
      };
      if (Object.keys(patch).length === 0 || !existing.id) return merged;
      try {
        await this.client.update(existing.id, patch);
      } catch {
        // A failed refresh must not block the interaction; the read result is still valid.
        return merged;
      }
      return merged;
    }

    const data: Record<string, unknown> = {
      user_id: input.userId,
      username: text(input.username, 64),
      first_name: text(input.firstName, 128),
      language_code: text(input.languageCode, 16),
      language: languageFromCode(input.languageCode),
      role: reconcileRole("STANDARD_USER", input.isOwner),
      ai_mode: "assistant",
      plan: "FREE",
      status: "active",
      registered_at: now,
      last_seen_at: now,
      last_command: input.command?.slice(0, 40) ?? "",
      state: "",
      state_expires_at: "",
      consent_at: "",
    };
    try {
      const created = await this.client.create(data);
      return mapUser({ ...data, id: created?.id ?? "" });
    } catch {
      return null;
    }
  }

  /** Saves a user preference. Returns the merged profile, or null when it could not save. */

  /** Platform role change. Root protection is enforced by the caller, not here. */
  async setRole(userId: number, role: PlatformRole): Promise<boolean> {
    const existing = await this.get(userId);
    if (!existing || !existing.id) return false;
    try {
      await this.client.update(existing.id, { role, updated_at: new Date().toISOString() });
      return true;
    } catch {
      return false;
    }
  }

  /** Internal entitlement change. No payment is ever taken inside the bot. */
  async setPlan(userId: number, plan: Plan): Promise<boolean> {
    const existing = await this.get(userId);
    if (!existing || !existing.id) return false;
    try {
      await this.client.update(existing.id, { plan, updated_at: new Date().toISOString() });
      return true;
    } catch {
      return false;
    }
  }

  async setPreference(
    userId: number,
    patch: { language?: Language; aiMode?: AiMode },
  ): Promise<UserProfile | null> {
    const existing = await this.get(userId);
    if (!existing || !existing.id) return null;
    const data: Record<string, unknown> = {};
    if (patch.language && patch.language !== existing.language) data.language = patch.language;
    if (patch.aiMode && patch.aiMode !== existing.aiMode) data.ai_mode = patch.aiMode;
    if (Object.keys(data).length === 0) return existing;
    try {
      await this.client.update(existing.id, data);
    } catch {
      return null;
    }
    return {
      ...existing,
      language: patch.language ?? existing.language,
      aiMode: patch.aiMode ?? existing.aiMode,
    };
  }

  /** Stores the pending conversation state used by multi-step flows. */
  async setState(
    userId: number,
    state: string,
    ttlMs = USER_STATE_TTL_MS,
  ): Promise<boolean> {
    const existing = await this.get(userId);
    if (!existing || !existing.id) return false;
    try {
      await this.client.update(existing.id, {
        state: state.slice(0, 64),
        state_expires_at: new Date(Date.now() + ttlMs).toISOString(),
      });
      return true;
    } catch {
      return false;
    }
  }

  /** Clears the pending state. Returns false when there was nothing to clear. */
  async clearState(userId: number): Promise<boolean> {
    const existing = await this.get(userId);
    if (!existing || !existing.id) return false;
    if (!existing.state) return false;
    try {
      await this.client.update(existing.id, { state: "", state_expires_at: "" });
      return true;
    } catch {
      return false;
    }
  }

  /** Bounded registry size. Reported as a lower bound when the read is truncated. */
  async count(cap = 500): Promise<{ value: number; exact: boolean }> {
    try {
      const page = await this.client.filter({}, { limit: cap });
      const items = page?.items ?? [];
      return { value: items.length, exact: items.length < cap };
    } catch {
      return { value: 0, exact: false };
    }
  }
}
