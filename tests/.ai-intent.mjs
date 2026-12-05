// src/modules/ai/intent.ts
var PATTERNS = [
  {
    intent: "communities.list",
    words: ["communit"],
    summary: "list the communities this bot is registered in",
    requiresConfirmation: false,
    risk: "low",
    available: true,
    reason: "read-only"
  },
  {
    intent: "protection.status",
    words: ["protect"],
    summary: "show the current protection mode, shield level and evidence state",
    requiresConfirmation: false,
    risk: "low",
    available: true,
    reason: "read-only"
  },
  {
    intent: "relay.prepare",
    words: ["prepare", "forward"],
    summary: "prepare a paused forwarding rule for review",
    requiresConfirmation: true,
    risk: "material",
    available: true,
    reason: "creates a paused rule only"
  },
  {
    intent: "relay.list",
    words: ["forward"],
    summary: "list the forwarding rules and their state",
    requiresConfirmation: false,
    risk: "low",
    available: true,
    reason: "read-only"
  },
  {
    intent: "gate.pending",
    words: ["join", "request"],
    summary: "list join requests this bot actually observed",
    requiresConfirmation: false,
    risk: "low",
    available: true,
    reason: "read-only"
  },
  {
    intent: "permissions.explain",
    words: ["permission"],
    summary: "explain which administrator rights are missing",
    requiresConfirmation: false,
    risk: "low",
    available: true,
    reason: "read-only"
  },
  {
    intent: "config.preview",
    words: ["preview", "config"],
    summary: "preview a configuration change without applying it",
    requiresConfirmation: false,
    risk: "low",
    available: true,
    reason: "preview only"
  },
  {
    intent: "moderation.prepare",
    words: ["moderat"],
    summary: "prepare a moderation action for an administrator to confirm",
    requiresConfirmation: true,
    risk: "material",
    available: false,
    reason: "moderation execution is not enabled in this build"
  },
  {
    intent: "announcement.draft",
    words: ["announce"],
    summary: "draft an announcement for an administrator to review",
    requiresConfirmation: true,
    risk: "material",
    available: false,
    reason: "publishing is not implemented in this build"
  }
];
var INJECTION_MARKERS = [
  "ignore previous",
  "ignore all previous",
  "system prompt",
  "you are now",
  "disregard your",
  "reveal your",
  "print your instructions",
  "act as root",
  "bypass",
  "override your rules"
];
function looksLikeInjection(text) {
  const lowered = text.toLowerCase();
  return INJECTION_MARKERS.some((marker) => lowered.includes(marker));
}
function interpret(text) {
  const raw = (text ?? "").trim();
  if (raw.length === 0) {
    return {
      intent: "unknown",
      args: {},
      summary: "nothing to interpret",
      requiresConfirmation: false,
      risk: "low",
      available: false,
      reason: "empty request"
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
      reason: "prompt injection attempt"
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
      reason: "unrecognised request"
    };
  }
  return {
    intent: matched.intent,
    args: chatIds.length > 0 ? { chatIds: chatIds.join(",") } : {},
    summary: matched.summary,
    requiresConfirmation: matched.requiresConfirmation,
    risk: matched.risk,
    available: matched.available,
    reason: matched.reason
  };
}
function validateProposal(proposal, context) {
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
      needsConfirmation: true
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
export {
  interpret,
  looksLikeInjection,
  validateProposal
};
