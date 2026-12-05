// src/lib/flow.ts
var MAX_ACTION_CHAINS = 2;
var TRIGGERS = [
  "message",
  "member_joined",
  "join_request",
  "channel_post",
  "security_incident",
  "config_change",
  "manual"
];
var ACTION_KINDS = ["notify_owners", "send_chat_message", "insight_digest", "studio_announce", "support_ticket"];
function isFlowTrigger(value) {
  return typeof value === "string" && TRIGGERS.includes(value);
}
function isActionKind(value) {
  return typeof value === "string" && ACTION_KINDS.includes(value);
}
function parseFlowState(value) {
  const raw = String(value ?? "").toUpperCase();
  return raw === "ACTIVE" || raw === "PAUSED" ? raw : "DISABLED";
}
function parseConditions(raw) {
  if (typeof raw !== "string" || raw.trim() === "") return {};
  try {
    const parsed = JSON.parse(raw);
    const conditions = {};
    if (Array.isArray(parsed.keywords)) {
      conditions.keywords = parsed.keywords.map((k) => String(k)).filter(Boolean).slice(0, 10);
    }
    if (typeof parsed.exact === "string" && parsed.exact !== "") conditions.exact = parsed.exact;
    if (parsed.messageType === "text" || parsed.messageType === "media" || parsed.messageType === "any") {
      conditions.messageType = parsed.messageType;
    }
    if (["NORMAL", "ELEVATED", "CRITICAL", "CUSTOM"].includes(String(parsed.securityLevel))) {
      conditions.securityLevel = parsed.securityLevel;
    }
    if (["joined", "left", "removed"].includes(String(parsed.membership))) {
      conditions.membership = parsed.membership;
    }
    return conditions;
  } catch {
    return {};
  }
}
function parseActions(raw) {
  if (typeof raw !== "string" || raw.trim() === "") return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((entry) => entry && isActionKind(entry.kind)).map((entry) => ({
      kind: entry.kind,
      text: String(entry.text ?? "").slice(0, 500)
    })).slice(0, 3);
  } catch {
    return [];
  }
}
function mapWorkflow(record) {
  return {
    id: String(record.id ?? ""),
    chatId: Number(record.chat_id ?? 0),
    name: String(record.name ?? "").slice(0, 60),
    trigger: isFlowTrigger(record.trigger) ? record.trigger : "message",
    conditions: parseConditions(record.conditions),
    actions: parseActions(record.actions),
    state: parseFlowState(record.state),
    enabled: record.enabled === true,
    runCount: Number(record.run_count ?? 0),
    lastRunAt: String(record.last_run_at ?? ""),
    error: String(record.error ?? ""),
    createdAt: String(record.created_date ?? ""),
    createdBy: Number(record.created_by ?? 0)
  };
}
function matchesConditions(workflow, event) {
  const conditions = workflow.conditions;
  if (conditions.exact !== void 0) {
    if (event.text === void 0 || event.text !== conditions.exact) return false;
  }
  if (conditions.keywords && conditions.keywords.length > 0) {
    if (event.text === void 0) return false;
    const haystack = event.text.toLowerCase();
    if (!conditions.keywords.some((keyword) => haystack.includes(keyword.toLowerCase()))) return false;
  }
  if (conditions.messageType && conditions.messageType !== "any") {
    if (event.messageType !== conditions.messageType) return false;
  }
  if (conditions.securityLevel) {
    if (event.securityLevel !== conditions.securityLevel) return false;
  }
  if (conditions.membership) {
    if (event.membership !== conditions.membership) return false;
  }
  return true;
}
function dedupeKey(workflowId, eventId) {
  return `${workflowId}:${eventId}`;
}
function decide(workflow, event) {
  if (workflow.state !== "ACTIVE" || !workflow.enabled) return { fire: false, reason: `workflow is ${workflow.state}` };
  if (workflow.trigger !== event.trigger) return { fire: false, reason: "trigger mismatch" };
  if (event.chatId === null || workflow.chatId !== event.chatId) return { fire: false, reason: "different community" };
  if ((event.depth ?? 0) > MAX_ACTION_CHAINS) return { fire: false, reason: "loop budget exhausted" };
  if (workflow.actions.length === 0) return { fire: false, reason: "workflow has no actions" };
  if (!matchesConditions(workflow, event)) return { fire: false, reason: "conditions not met" };
  return { fire: true, reason: "matched" };
}
var FlowRepository = class {
  constructor(client, runs = null) {
    this.client = client;
    this.runs = runs;
  }
  async list(chatId, limit = 8) {
    try {
      const page = await this.client.filter({ chat_id: chatId }, { limit: 20, sort: "-created_date" });
      return (page.items ?? []).map(mapWorkflow).slice(0, limit);
    } catch {
      return [];
    }
  }
  /** Every active workflow for a chat, used by the event middleware. */
  async active(chatId) {
    const all = await this.list(chatId, 20);
    return all.filter((workflow) => workflow.state === "ACTIVE" && workflow.enabled);
  }
  async get(id) {
    try {
      const page = await this.client.filter({ id }, { limit: 1 });
      const row = (page.items ?? [])[0];
      return row ? mapWorkflow(row) : null;
    } catch {
      return null;
    }
  }
  async create(input) {
    try {
      const row = await this.client.create({
        chat_id: input.chatId,
        name: input.name.slice(0, 60),
        trigger: input.trigger,
        conditions: JSON.stringify(input.conditions),
        actions: JSON.stringify(input.actions),
        state: "DISABLED",
        enabled: false,
        run_count: 0,
        created_by: input.actorId,
        updated_by: input.actorId
      });
      return mapWorkflow(row);
    } catch {
      return null;
    }
  }
  async setState(id, state, actorId) {
    try {
      await this.client.update(id, { state, enabled: state === "ACTIVE", updated_by: actorId });
      return true;
    } catch {
      return false;
    }
  }
  async updateTrigger(id, trigger, actorId) {
    try {
      await this.client.update(id, { trigger, updated_by: actorId });
      return true;
    } catch {
      return false;
    }
  }
  async updateActions(id, actions, actorId) {
    try {
      await this.client.update(id, { actions: JSON.stringify(actions.slice(0, 3)), updated_by: actorId });
      return true;
    } catch {
      return false;
    }
  }
  async verifyState(id, state) {
    const workflow = await this.get(id);
    return workflow?.state === state;
  }
  async emergencyStop(chatId, actorId) {
    const all = await this.list(chatId, 20);
    let stopped = 0;
    for (const workflow of all) {
      if (workflow.state === "DISABLED") continue;
      if (await this.setState(workflow.id, "DISABLED", actorId)) stopped += 1;
    }
    return stopped;
  }
  async markRun(id, runCount) {
    try {
      await this.client.update(id, { run_count: runCount, last_run_at: (/* @__PURE__ */ new Date()).toISOString() });
      return true;
    } catch {
      return false;
    }
  }
  async recordRun(input) {
    if (!this.runs) return false;
    try {
      await this.runs.create({
        workflow_id: input.workflowId,
        chat_id: input.chatId,
        trigger: input.trigger,
        event_id: input.eventId,
        dedupe_key: dedupeKey(input.workflowId, input.eventId),
        state: input.state,
        steps: JSON.stringify(input.steps.slice(0, 6)),
        error: (input.error ?? "").slice(0, 300),
        at: (/* @__PURE__ */ new Date()).toISOString()
      });
      return true;
    } catch {
      return false;
    }
  }
  async history(workflowId, limit = 6) {
    if (!this.runs) return [];
    try {
      const page = await this.runs.filter({ workflow_id: workflowId }, { limit, sort: "-created_date" });
      return (page.items ?? []).map((row) => {
        let steps = [];
        try {
          const parsed = JSON.parse(String(row.steps ?? "[]"));
          if (Array.isArray(parsed)) steps = parsed.map((s) => String(s));
        } catch {
          steps = [];
        }
        return { state: String(row.state ?? ""), at: String(row.at ?? ""), error: String(row.error ?? ""), steps };
      });
    } catch {
      return [];
    }
  }
  /** True when this exact event already produced a run for this workflow. */
  async alreadyRan(workflowId, eventId) {
    if (!this.runs) return false;
    try {
      const page = await this.runs.filter({ dedupe_key: dedupeKey(workflowId, eventId) }, { limit: 1 });
      return (page.items ?? []).length > 0;
    } catch {
      return true;
    }
  }
};
export {
  FlowRepository,
  MAX_ACTION_CHAINS,
  decide,
  dedupeKey,
  isActionKind,
  isFlowTrigger,
  mapWorkflow,
  matchesConditions,
  parseActions,
  parseConditions,
  parseFlowState
};
