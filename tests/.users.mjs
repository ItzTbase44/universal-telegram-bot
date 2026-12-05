// src/lib/users.ts
var AI_MODES = ["assistant", "copilot", "autopilot", "shadow"];
var PLANS = ["FREE", "PRO", "BUSINESS", "ENTERPRISE", "LIFETIME_PREMIUM"];
var LANGUAGES = ["en", "bn", "ar"];
var ROLES = ["GLOBAL_OWNER", "REGISTERED_USER", "RESTRICTED_USER"];
var USER_STATE_TTL_MS = 15 * 60 * 1e3;
var LAST_SEEN_WRITE_MS = 10 * 60 * 1e3;
function pick(allowed, value, fallback) {
  const normalized = String(value ?? "").trim();
  const lower = normalized.toLowerCase();
  const match = allowed.find((item) => item.toLowerCase() === lower);
  return match ?? fallback;
}
function parseAiMode(value) {
  return pick(AI_MODES, value, "assistant");
}
function parsePlan(value) {
  return pick(PLANS, value, "FREE");
}
function parseLanguage(value) {
  return pick(LANGUAGES, value, "en");
}
function languageFromCode(value) {
  const code = String(value ?? "").trim().toLowerCase();
  if (code.startsWith("bn")) return "bn";
  if (code.startsWith("ar")) return "ar";
  return "en";
}
function parseRole(value) {
  return pick(ROLES, value, "REGISTERED_USER");
}
function parseStatus(value) {
  return String(value ?? "").trim().toLowerCase() === "suspended" ? "suspended" : "active";
}
function toUserId(value) {
  const parsed = typeof value === "number" ? value : Number.parseInt(String(value ?? "").trim(), 10);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null;
}
function text(value, max = 64) {
  return typeof value === "string" ? value.slice(0, max) : "";
}
function mapUser(record) {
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
    consentAt: text(record.consent_at, 40)
  };
}
function reconcileRole(stored, isOwner) {
  if (isOwner) return "GLOBAL_OWNER";
  if (stored === "GLOBAL_OWNER") return "REGISTERED_USER";
  if (stored === "RESTRICTED_USER") return "RESTRICTED_USER";
  return "REGISTERED_USER";
}
function isStateExpired(profile, now = Date.now()) {
  if (!profile.state) return true;
  const at = Date.parse(profile.stateExpiresAt);
  return !Number.isFinite(at) || at <= now;
}
var UserRepository = class {
  constructor(client) {
    this.client = client;
  }
  async get(userId) {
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
  async upsert(input) {
    if (toUserId(input.userId) === null) return null;
    const existing = await this.get(input.userId);
    const now = (/* @__PURE__ */ new Date()).toISOString();
    if (existing) {
      const role = reconcileRole(existing.role, input.isOwner);
      const patch = {};
      if (input.username !== void 0 && input.username !== existing.username) {
        patch.username = text(input.username, 64);
      }
      if (input.firstName !== void 0 && input.firstName !== existing.firstName) {
        patch.first_name = text(input.firstName, 128);
      }
      if (input.languageCode !== void 0 && input.languageCode !== existing.languageCode) {
        patch.language_code = text(input.languageCode, 16);
      }
      if (role !== existing.role) patch.role = role;
      const lastSeen = Date.parse(existing.lastSeenAt);
      if (!Number.isFinite(lastSeen) || Date.now() - lastSeen >= LAST_SEEN_WRITE_MS) {
        patch.last_seen_at = now;
      }
      const command = input.command?.slice(0, 40);
      if (command && command !== existing.lastCommand) patch.last_command = command;
      const merged = {
        ...existing,
        username: patch.username ?? existing.username,
        firstName: patch.first_name ?? existing.firstName,
        languageCode: patch.language_code ?? existing.languageCode,
        role,
        lastSeenAt: patch.last_seen_at ?? existing.lastSeenAt,
        lastCommand: command ?? existing.lastCommand
      };
      if (Object.keys(patch).length === 0 || !existing.id) return merged;
      try {
        await this.client.update(existing.id, patch);
      } catch {
        return merged;
      }
      return merged;
    }
    const data = {
      user_id: input.userId,
      username: text(input.username, 64),
      first_name: text(input.firstName, 128),
      language_code: text(input.languageCode, 16),
      language: languageFromCode(input.languageCode),
      role: reconcileRole("REGISTERED_USER", input.isOwner),
      ai_mode: "assistant",
      plan: "FREE",
      status: "active",
      registered_at: now,
      last_seen_at: now,
      last_command: input.command?.slice(0, 40) ?? "",
      state: "",
      state_expires_at: "",
      consent_at: ""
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
  async setRole(userId, role) {
    const existing = await this.get(userId);
    if (!existing || !existing.id) return false;
    try {
      await this.client.update(existing.id, { role, updated_at: (/* @__PURE__ */ new Date()).toISOString() });
      return true;
    } catch {
      return false;
    }
  }
  /** Internal entitlement change. No payment is ever taken inside the bot. */
  async setPlan(userId, plan) {
    const existing = await this.get(userId);
    if (!existing || !existing.id) return false;
    try {
      await this.client.update(existing.id, { plan, updated_at: (/* @__PURE__ */ new Date()).toISOString() });
      return true;
    } catch {
      return false;
    }
  }
  async setPreference(userId, patch) {
    const existing = await this.get(userId);
    if (!existing || !existing.id) return null;
    const data = {};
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
      aiMode: patch.aiMode ?? existing.aiMode
    };
  }
  /** Stores the pending conversation state used by multi-step flows. */
  async setState(userId, state, ttlMs = USER_STATE_TTL_MS) {
    const existing = await this.get(userId);
    if (!existing || !existing.id) return false;
    try {
      await this.client.update(existing.id, {
        state: state.slice(0, 64),
        state_expires_at: new Date(Date.now() + ttlMs).toISOString()
      });
      return true;
    } catch {
      return false;
    }
  }
  /** Clears the pending state. Returns false when there was nothing to clear. */
  async clearState(userId) {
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
  async count(cap = 500) {
    try {
      const page = await this.client.filter({}, { limit: cap });
      const items = page?.items ?? [];
      return { value: items.length, exact: items.length < cap };
    } catch {
      return { value: 0, exact: false };
    }
  }
};
export {
  AI_MODES,
  LANGUAGES,
  PLANS,
  ROLES,
  USER_STATE_TTL_MS,
  UserRepository,
  isStateExpired,
  languageFromCode,
  mapUser,
  parseAiMode,
  parseLanguage,
  parsePlan,
  parseRole,
  parseStatus,
  reconcileRole,
  toUserId
};
