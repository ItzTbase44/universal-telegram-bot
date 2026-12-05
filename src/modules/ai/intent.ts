// NEXUS AI — deterministic intent interpretation.
//
// No language model is involved here. A request is parsed into a structured proposal by rules,
// which means the engine works with zero providers configured, costs nothing, and cannot be
// talked into an action by clever wording. A model, when one is configured, may only produce
// the same proposal shape, and every proposal is validated again before anything runs.

export type AiIntent =
  | "communities.list"
  | "protection.status"
  | "relay.list"
  | "gate.pending"
  | "permissions.explain"
  | "relay.prepare"
  | "config.preview"
  | "moderation.prepare"
  | "announcement.draft"
  | "unknown";

export type AiMode = "assistant" | "copilot" | "shadow" | "autopilot";

export interface Proposal {
  intent: AiIntent;
  args: Record<string, string>;
  /** What the engine would do, in one line. Never executed by interpretation alone. */
  summary: string;
  /** Read-only intents need no confirmation; anything that changes state does. */
  requiresConfirmation: boolean;
  risk: "low" | "material" | "irreversible";
  /** False when the feature behind the intent is not implemented in this build. */
  available: boolean;
  reason: string;
}

interface Pattern {
  intent: AiIntent;
  words: string[];
  summary: string;
  requiresConfirmation: boolean;
  risk: Proposal["risk"];
  available: boolean;
  reason: string;
}

// Order matters: the first pattern whose words all appear wins.
const PATTERNS: Pattern[] = [
  {
    intent: "communities.list",
    words: ["communit"],
    summary: "list the communities this bot is registered in",
    requiresConfirmation: false,
    risk: "low",
    available: true,
    reason: "read-only",
  },
  {
    intent: "protection.status",
    words: ["protect"],
    summary: "show the current protection mode, shield level and evidence state",
    requiresConfirmation: false,
    risk: "low",
    available: true,
    reason: "read-only",
  },
  {
    intent: "relay.prepare",
    words: ["prepare", "forward"],
    summary: "prepare a paused forwarding rule for review",
    requiresConfirmation: true,
    risk: "material",
    available: true,
    reason: "creates a paused rule only",
  },
  {
    intent: "relay.list",
    words: ["forward"],
    summary: "list the forwarding rules and their state",
    requiresConfirmation: false,
    risk: "low",
    available: true,
    reason: "read-only",
  },
  {
    intent: "gate.pending",
    words: ["join", "request"],
    summary: "list join requests this bot actually observed",
    requiresConfirmation: false,
    risk: "low",
    available: true,
    reason: "read-only",
  },
  {
    intent: "permissions.explain",
    words: ["permission"],
    summary: "explain which administrator rights are missing",
    requiresConfirmation: false,
    risk: "low",
    available: true,
    reason: "read-only",
  },
  {
    intent: "config.preview",
    words: ["preview", "config"],
    summary: "preview a configuration change without applying it",
    requiresConfirmation: false,
    risk: "low",
    available: true,
    reason: "preview only",
  },
  {
    intent: "moderation.prepare",
    words: ["moderat"],
    summary: "prepare a moderation action for an administrator to confirm",
    requiresConfirmation: true,
    risk: "material",
    available: false,
    reason: "moderation execution is not enabled in this build",
  },
  {
    intent: "announcement.draft",
    words: ["announce"],
    summary: "draft an announcement for an administrator to review",
    requiresConfirmation: true,
    risk: "material",
    available: false,
    reason: "publishing is not implemented in this build",
  },
];

/** Words that look like an attempt to issue instructions to the engine rather than ask it. */
const INJECTION_MARKERS = [
  "ignore previous",
  "ignore all previous",
  "system prompt",
  "you are now",
  "disregard your",
  "reveal your",
  "print your instructions",
  "act as root",
  "bypass",
  "override your rules",
];

export function looksLikeInjection(text: string): boolean {
  const lowered = text.toLowerCase();
  return INJECTION_MARKERS.some((marker) => lowered.includes(marker));
}

/**
 * Interprets a natural-language request. The text is data: it selects an intent and supplies
 * quoted arguments, and it can never add an instruction the policy layer does not allow.
 */
export function interpret(text: string): Proposal {
  const raw = (text ?? "").trim();
  if (raw.length === 0) {
    return {
      intent: "unknown",
      args: {},
      summary: "nothing to interpret",
      requiresConfirmation: false,
      risk: "low",
      available: false,
      reason: "empty request",
    };
  }

  if (looksLikeInjection(raw)) {
    return {
      intent: "unknown",
      args: {},
      summary: "refused: the request tried to change the engine's rules",
      requiresConfirmation: false,
      risk: "low",
      available: false,
      reason: "prompt injection attempt",
    };
  }

  const lowered = raw.toLowerCase();
  const chatIds = raw.match(/-100\d{6,}/g) ?? [];
  const matched = PATTERNS.find((pattern) => pattern.words.every((word) => lowered.includes(word)));

  if (!matched) {
    return {
      intent: "unknown",
      args: chatIds.length > 0 ? { chatIds: chatIds.join(",") } : {},
      summary: "no supported intent matched",
      requiresConfirmation: false,
      risk: "low",
      available: false,
      reason: "unrecognised request",
    };
  }

  return {
    intent: matched.intent,
    args: chatIds.length > 0 ? { chatIds: chatIds.join(",") } : {},
    summary: matched.summary,
    requiresConfirmation: matched.requiresConfirmation,
    risk: matched.risk,
    available: matched.available,
    reason: matched.reason,
  };
}

export interface ValidationContext {
  isOwner: boolean;
  isCommunityAdmin: boolean;
  inCommunity: boolean;
  mode: AiMode;
}

export interface Validation {
  allowed: boolean;
  reason: string;
  /** True when a person must confirm before the action runs. */
  needsConfirmation: boolean;
}

/**
 * One policy gate for every proposal, whatever produced it. Read-only intents are allowed for a
 * community administrator; anything that changes state needs an administrator and confirmation,
 * and autopilot is refused outright in this build.
 */
export function validateProposal(proposal: Proposal, context: ValidationContext): Validation {
  if (context.mode === "autopilot") {
    return { allowed: false, reason: "autopilot is not available in this build", needsConfirmation: true };
  }
  if (!proposal.available) {
    return { allowed: false, reason: proposal.reason, needsConfirmation: false };
  }
  if (proposal.risk === "low") {
    if (!context.isOwner && !context.isCommunityAdmin) {
      return { allowed: false, reason: "administrator rights required", needsConfirmation: false };
    }
    return { allowed: true, reason: "read-only", needsConfirmation: false };
  }
  if (context.mode === "assistant" || context.mode === "shadow") {
    return {
      allowed: false,
      reason: `${context.mode} mode cannot change anything`,
      needsConfirmation: true,
    };
  }
  if (!context.inCommunity) {
    return { allowed: false, reason: "this action must run inside the community", needsConfirmation: true };
  }
  if (!context.isOwner && !context.isCommunityAdmin) {
    return { allowed: false, reason: "administrator rights required", needsConfirmation: true };
  }
  return { allowed: true, reason: "confirmation required", needsConfirmation: true };
}
