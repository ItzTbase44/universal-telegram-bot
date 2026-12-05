// src/lib/events.ts
function chatOf(record) {
  const chat = record?.chat;
  return {
    id: typeof chat?.id === "number" ? chat.id : null,
    type: typeof chat?.type === "string" ? chat.type : null
  };
}
function normalizeUpdate(update, now = Date.now()) {
  const updateId = typeof update.update_id === "number" ? update.update_id : null;
  const at = new Date(now).toISOString();
  const base = { updateId, at, correlationId: `u${updateId ?? "x"}`, status: "normalized" };
  const message = update.message;
  const edited = update.edited_message;
  const post = update.channel_post;
  const editedPost = update.edited_channel_post;
  const callback = update.callback_query;
  const member = update.chat_member;
  const myMember = update.my_chat_member;
  const joinRequest = update.chat_join_request;
  const fromOf = (record) => {
    const from = record?.from;
    return typeof from?.id === "number" ? from.id : null;
  };
  const idOf = (record) => typeof record?.message_id === "number" ? record.message_id : null;
  for (const [record, type] of [
    [message, "message"],
    [edited, "message.edited"],
    [post, "channel_post"],
    [editedPost, "channel_post.edited"]
  ]) {
    if (record) {
      const chat = chatOf(record);
      return { ...base, id: `${updateId ?? "x"}:${type}`, chatId: chat.id, chatType: chat.type, actorId: fromOf(record), type, messageId: idOf(record), reason: "" };
    }
  }
  if (callback) {
    const chat = chatOf(callback.message);
    return { ...base, id: `${updateId ?? "x"}:callback`, chatId: chat.id, chatType: chat.type, actorId: fromOf(callback), type: "callback", messageId: idOf(callback.message), reason: "" };
  }
  if (member || myMember) {
    const record = member ?? myMember;
    const chat = chatOf(record);
    const actor = record.from;
    return {
      ...base,
      id: `${updateId ?? "x"}:member`,
      chatId: chat.id,
      chatType: chat.type,
      actorId: typeof actor?.id === "number" ? actor.id : null,
      type: myMember ? "bot.membership" : "member.status",
      messageId: null,
      reason: ""
    };
  }
  if (joinRequest) {
    const chat = chatOf(joinRequest);
    return { ...base, id: `${updateId ?? "x"}:join_request`, chatId: chat.id, chatType: chat.type, actorId: fromOf(joinRequest), type: "join_request", messageId: null, reason: "" };
  }
  return { ...base, id: `${updateId ?? "x"}:unknown`, chatId: null, chatType: null, actorId: null, type: "system", messageId: null, status: "ignored", reason: "unsupported update type" };
}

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

// src/lib/insight.ts
var LISTING_CAP = 100;
function rangeFor(key, now = Date.now()) {
  const label = key === "today" ? "today" : key === "7d" ? "last 7 days" : key === "30d" ? "last 30 days" : "all stored history";
  if (key === "all") return { key, label, since: null };
  const hours = key === "today" ? 24 : key === "7d" ? 24 * 7 : 24 * 30;
  return { key, label, since: new Date(now - hours * 36e5).toISOString() };
}
function stampOf(row) {
  for (const field of ["at", "created_date", "applied_at", "published_at", "synced_at", "updated_at"]) {
    const value = row[field];
    if (typeof value === "string" && value.length >= 10) return value;
  }
  return "";
}
function withinRange(row, range) {
  if (!range.since) return true;
  const stamp = stampOf(row);
  if (stamp === "") return false;
  return stamp >= range.since;
}
async function countRows(client, range, query = {}) {
  if (!client) return { value: 0, coverage: "unavailable" };
  try {
    const page = await client.filter(query, { limit: LISTING_CAP, sort: "-created_date" });
    const items = page.items ?? [];
    const matched = items.filter((row) => withinRange(row, range));
    return { value: matched.length, coverage: items.length >= LISTING_CAP ? "capped" : "exact" };
  } catch {
    return { value: 0, coverage: "unavailable" };
  }
}
async function digest(sources, chatId, now = Date.now()) {
  const range = rangeFor("today", now);
  const [shield, moderation, support, vault] = await Promise.all([
    countRows(sources.shield, range, { chat_id: chatId }),
    countRows(sources.moderation, range, { chat_id: chatId }),
    countRows(sources.support, range),
    countRows(sources.vault, range, { tenant_chat_id: chatId })
  ]);
  const part = (label, count) => count.coverage === "unavailable" ? `${label} n/a` : `${label} ${count.value}${count.coverage === "capped" ? "+" : ""}`;
  return `\u{1F4CA} ${part("shield", shield)} \xB7 ${part("moderation", moderation)} \xB7 ${part("tickets", support)} \xB7 ${part("files", vault)} <i>(last 24h)</i>`;
}

// src/lib/journal.ts
function newActionRef(prefix, now = Date.now(), random = Math.random()) {
  const time = now.toString(36).slice(-6);
  const noise = Math.floor(random * 46656).toString(36).padStart(3, "0");
  return `${prefix}${time}${noise}`.slice(0, 16);
}

// src/middleware/flow-events.ts
var TRIGGER_MAP = {
  message: "message",
  "member.joined": "member_joined",
  join_request: "join_request",
  channel_post: "channel_post",
  "security.incident": "security_incident",
  "config.change": "config_change"
};
function isSyntheticChat(chatId) {
  return chatId !== null && chatId <= -1009999999e3 && chatId >= -1009999999999;
}
async function creatorStillAuthorized(deps, ctx, workflow) {
  if (workflow.createdBy === 0) return true;
  if (deps.config.ownerIds.includes(workflow.createdBy)) return true;
  try {
    const member = await ctx.api.getChatMember(workflow.chatId, workflow.createdBy);
    return member.status === "administrator" || member.status === "creator";
  } catch {
    return false;
  }
}
function flowEvents(deps) {
  return async (ctx, next) => {
    await next();
    if (!deps.flow) return;
    try {
      const event = normalizeUpdate(ctx.update);
      const trigger = TRIGGER_MAP[event.type];
      if (!trigger) return;
      if (isSyntheticChat(event.chatId)) return;
      const chatId = event.chatId;
      if (chatId === null) return;
      const store = new FlowRepository(deps.flow, deps.flowRuns);
      const workflows = await store.active(chatId);
      if (workflows.length === 0) return;
      const message = ctx.update.message;
      const text = message?.text ?? message?.caption;
      const flowEvent = {
        id: `${event.type}:${event.updateId ?? "0"}`,
        chatId,
        trigger,
        text,
        messageType: text ? "text" : "media",
        membership: trigger === "member_joined" ? "joined" : void 0,
        depth: 0,
        actorId: event.actorId ?? 0
      };
      for (const workflow of workflows) {
        const decision = decide(workflow, flowEvent);
        if (!decision.fire) continue;
        if (!await creatorStillAuthorized(deps, ctx, workflow)) {
          await store.setState(workflow.id, "PAUSED", 0);
          await store.recordRun({
            workflowId: workflow.id,
            chatId,
            trigger: workflow.trigger,
            eventId: flowEvent.id,
            state: "SKIPPED",
            steps: [],
            error: "creator lost staff rights; workflow paused"
          });
          continue;
        }
        if (await store.alreadyRan(workflow.id, flowEvent.id)) continue;
        const steps = [];
        let error = "";
        const outcome = await deps.journal.run(
          {
            actionRef: newActionRef("flow"),
            updateId: Number(event.updateId ?? 0),
            actorId: event.actorId ?? 0,
            chatId,
            engine: "flow",
            actionType: `flow.${workflow.trigger}`,
            args: { workflowId: workflow.id, eventId: flowEvent.id },
            risk: "material",
            authStatus: "event",
            idempotencyKey: `flow:${workflow.id}:${flowEvent.id}`
          },
          async () => {
            for (const action of workflow.actions) {
              steps.push(action.kind);
              if (action.kind === "notify_owners") {
                for (const ownerId of deps.config.ownerIds.slice(0, 2)) {
                  await ctx.api.sendMessage(ownerId, `\u{1F500} <b>${workflow.name}</b> fired in <code>${chatId}</code>`, { parse_mode: "HTML" }).catch(() => void 0);
                }
              } else if (action.kind === "send_chat_message") {
                await ctx.api.sendMessage(chatId, action.text || workflow.name).catch(() => void 0);
              } else if (action.kind === "insight_digest") {
                const line = await digest(deps.analytics, chatId);
                await ctx.api.sendMessage(chatId, line, { parse_mode: "HTML" }).catch(() => void 0);
              } else if (action.kind === "studio_announce") {
                await deps.studio.create({
                  actor_id: workflow.createdBy || deps.config.ownerIds[0],
                  body: `${action.text || workflow.name}

${flowEvent.text ?? ""}`.slice(0, 900),
                  dest_chat_id: chatId,
                  media_kind: "text",
                  status: "DRAFT",
                  title: workflow.name.slice(0, 60)
                });
              } else if (action.kind === "support_ticket") {
                await deps.support.create({
                  user_id: flowEvent.actorId ?? 0,
                  subject: (flowEvent.text ?? workflow.name).slice(0, 60),
                  thread: JSON.stringify([{ at: (/* @__PURE__ */ new Date()).toISOString(), actorId: flowEvent.actorId ?? 0, body: (flowEvent.text ?? "").slice(0, 400), internal: false }]),
                  status: "OPEN",
                  priority: "NORMAL"
                });
              }
            }
            return true;
          }
        );
        if (!outcome.ok) error = "journal or action failed";
        await store.recordRun({
          workflowId: workflow.id,
          chatId,
          trigger: workflow.trigger,
          eventId: flowEvent.id,
          state: outcome.ok ? "COMPLETED" : outcome.state === "UNCERTAIN" ? "UNCERTAIN" : "FAILED",
          steps,
          error
        });
        if (outcome.ok) await store.markRun(workflow.id, workflow.runCount + 1);
      }
    } catch (error) {
      deps.log.warn("flow bridge failed", { error: error instanceof Error ? error.message : "unknown" });
    }
  };
}
export {
  flowEvents
};
