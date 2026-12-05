// src/middleware/owner.ts
function isOwner(deps, userId) {
  return userId !== void 0 && deps.config.ownerIds.includes(userId);
}

// src/ui/guard.ts
function escapeHtml(value) {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}
async function denyIfNotGroupStaff(deps, ctx, label) {
  const actor = ctx.from;
  if (!actor || actor.is_bot) {
    await ctx.reply("Anonymous and channel senders cannot use this command.").catch(() => void 0);
    return true;
  }
  if (isOwner(deps, actor.id)) return false;
  const chatId = ctx.chat?.id;
  let allowed = false;
  if (chatId !== void 0) {
    try {
      const member = await ctx.api.getChatMember(chatId, actor.id);
      allowed = member.status === "administrator" || member.status === "creator";
    } catch {
      allowed = false;
    }
  }
  if (allowed) return false;
  await ctx.reply("\u{1F512} Only the bot owner or a group administrator can do that.").catch(() => void 0);
  void deps.moderationAudit({
    chatId: chatId ?? null,
    actorId: actor.id,
    targetId: null,
    action: `denied:${label}`,
    outcome: "denied",
    dryRun: true,
    reason: "not owner or group admin"
  });
  return true;
}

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
var ACTION_KINDS = ["notify_owners", "send_chat_message", "insight_digest"];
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
    createdAt: String(record.created_date ?? "")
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

// src/commands/flow.ts
function decodeDraft(row) {
  if (!row) return null;
  const step = String(row.step ?? "name");
  if (step !== "name" && step !== "keyword") return null;
  const trigger = isFlowTrigger(row.trigger) ? row.trigger : "message";
  const action = isActionKind(row.action) ? row.action : "notify_owners";
  const keywords = String(row.keywords ?? "").split(",").map((word) => word.trim()).filter(Boolean).slice(0, 5);
  return { id: String(row.id ?? ""), step, name: String(row.name ?? "").slice(0, 60), trigger, action, keywords };
}
async function loadDraft(deps, userId) {
  if (!deps.flowDrafts) return null;
  try {
    const page = await deps.flowDrafts.filter({ user_id: userId }, { limit: 1 });
    return decodeDraft((page.items ?? [])[0] ?? null);
  } catch {
    return null;
  }
}
async function saveDraft(deps, userId, chatId, draft) {
  if (!deps.flowDrafts) return false;
  const payload = {
    user_id: userId,
    chat_id: chatId,
    step: draft.step,
    name: draft.name.slice(0, 60),
    trigger: draft.trigger,
    action: draft.action,
    keywords: draft.keywords.join(",")
  };
  try {
    const page = await deps.flowDrafts.filter({ user_id: userId }, { limit: 1 });
    const existing = (page.items ?? [])[0];
    if (existing) await deps.flowDrafts.update(String(existing.id), payload);
    else await deps.flowDrafts.create(payload);
    return true;
  } catch {
    return false;
  }
}
async function clearDraft(deps, userId, chatId) {
  await saveDraft(deps, userId, chatId, { step: "saved", name: "", trigger: "message", action: "notify_owners", keywords: [] });
}
var TRIGGER_LABEL = {
  message: "\u{1F4AC} New message",
  member_joined: "\u{1F464} New member",
  join_request: "\u{1F6AA} Join request",
  channel_post: "\u{1F4E3} Channel post",
  security_incident: "\u{1F6E1} Security incident",
  config_change: "\u2699\uFE0F Config change",
  manual: "\u25B6\uFE0F Manual only"
};
var ACTION_LABEL = {
  notify_owners: "\u{1F514} Notify owners",
  send_chat_message: "\u{1F4AC} Post in this chat",
  insight_digest: "\u{1F4CA} Post a 24h digest"
};
function registerFlowCommands(bot, deps) {
  const repo = () => deps.flow ? new FlowRepository(deps.flow, deps.flowRuns) : null;
  function isGroup(ctx) {
    const type = ctx.chat?.type;
    return type === "group" || type === "supergroup";
  }
  function summary(workflow) {
    const conditions = [
      workflow.conditions.exact ? `exact "${workflow.conditions.exact}"` : "",
      workflow.conditions.keywords?.length ? `keywords ${workflow.conditions.keywords.join(", ")}` : "",
      workflow.conditions.messageType && workflow.conditions.messageType !== "any" ? `type ${workflow.conditions.messageType}` : "",
      workflow.conditions.securityLevel ? `shield ${workflow.conditions.securityLevel}` : "",
      workflow.conditions.membership ? `membership ${workflow.conditions.membership}` : ""
    ].filter(Boolean);
    return [
      `<b>${escapeHtml(workflow.name)}</b> \xB7 ${workflow.state}`,
      `${TRIGGER_LABEL[workflow.trigger]} \u2192 ${workflow.actions.map((action) => ACTION_LABEL[action.kind]).join(", ") || "no action"}`,
      conditions.length ? `<i>${escapeHtml(conditions.join(" \xB7 "))}</i>` : "<i>no conditions</i>",
      `runs ${workflow.runCount}${workflow.lastRunAt ? ` \xB7 last ${escapeHtml(workflow.lastRunAt.slice(0, 16))}` : ""}`
    ].join("\n");
  }
  bot.command("flow", async (ctx) => {
    if (!isGroup(ctx)) {
      await ctx.reply("\u{1F500} FLOW manages one community's automations. Open /flow inside the group.").catch(() => void 0);
      return;
    }
    if (await denyIfNotGroupStaff(deps, ctx, "flow")) return;
    const chatId = ctx.chat.id;
    const store = repo();
    const workflows = store ? await store.list(chatId, 6) : [];
    const lines = ["\u{1F500} <b>NEXUS FLOW</b>", "", "<i>Event-driven automations for this community. Nothing fires until you enable it.</i>", ""];
    if (workflows.length === 0) lines.push("<i>No workflows yet.</i>");
    const rows = workflows.map((workflow) => [
      { text: `${workflow.state === "ACTIVE" ? "\u{1F7E2}" : workflow.state === "PAUSED" ? "\u{1F7E0}" : "\u26AB"} ${workflow.name.slice(0, 24)}`, callback_data: `f:v:${workflow.id}` }
    ]);
    await ctx.reply(lines.join("\n"), {
      parse_mode: "HTML",
      reply_markup: {
        inline_keyboard: [
          ...rows,
          [{ text: "\u2795 New workflow", callback_data: "f:n" }, { text: "\u{1F504} Refresh", callback_data: "f:l" }],
          [{ text: "\u{1F6D1} Emergency stop", callback_data: "f:x" }]
        ]
      }
    }).catch(() => void 0);
  });
  bot.callbackQuery("f:l", async (ctx) => {
    if (await denyIfNotGroupStaff(deps, ctx, "flow")) return;
    const chatId = ctx.chat?.id;
    if (!chatId) return;
    const store = repo();
    const workflows = store ? await store.list(chatId, 6) : [];
    await ctx.answerCallbackQuery().catch(() => void 0);
    const lines = ["\u{1F500} <b>NEXUS FLOW</b>", ""];
    if (workflows.length === 0) lines.push("<i>No workflows yet.</i>");
    for (const workflow of workflows) lines.push(summary(workflow), "");
    await ctx.editMessageText(lines.join("\n"), {
      parse_mode: "HTML",
      reply_markup: {
        inline_keyboard: [
          ...workflows.map((workflow) => [{ text: `\u2699\uFE0F ${workflow.name.slice(0, 26)}`, callback_data: `f:v:${workflow.id}` }]),
          [{ text: "\u2795 New workflow", callback_data: "f:n" }]
        ]
      }
    }).catch(() => void 0);
  });
  bot.callbackQuery("f:n", async (ctx) => {
    if (await denyIfNotGroupStaff(deps, ctx, "flow")) return;
    await ctx.answerCallbackQuery().catch(() => void 0);
    await saveDraft(deps, ctx.from.id, ctx.chat?.id ?? 0, { step: "name", name: "", trigger: "message", action: "notify_owners", keywords: [] });
    await ctx.editMessageText("\u{1F500} <b>New workflow</b>\n\nSend a name for this automation (max 60 characters).\n\n<i>/cancel to stop.</i>", { parse_mode: "HTML" }).catch(() => void 0);
  });
  bot.on("message:text", async (ctx, next) => {
    const userId = ctx.from?.id;
    if (!userId || !isGroup(ctx)) return next();
    const text = ctx.message.text ?? "";
    if (text.startsWith("/")) return next();
    const draft = await loadDraft(deps, userId);
    if (draft && draft.step === "name") {
      await saveDraft(deps, userId, ctx.chat?.id ?? 0, { ...draft, step: "name", name: text.slice(0, 60) });
      await ctx.reply("\u{1F500} Step 2 \u2014 what should start this workflow?", {
        reply_markup: {
          inline_keyboard: [
            ...Object.keys(TRIGGER_LABEL).map((trigger) => [{ text: TRIGGER_LABEL[trigger], callback_data: `f:t:${trigger}` }])
          ]
        }
      }).catch(() => void 0);
      return;
    }
    if (draft && draft.step === "keyword") {
      const keywords = text.split(",").map((word) => word.trim()).filter(Boolean).slice(0, 5);
      await saveDraft(deps, userId, ctx.chat?.id ?? 0, { ...draft, step: "name", keywords });
      await ctx.reply(`\u{1F500} Keyword filter saved: <i>${escapeHtml(keywords.join(", "))}</i>

Pick the action.`, {
        parse_mode: "HTML",
        reply_markup: {
          inline_keyboard: Object.keys(ACTION_LABEL).map((action) => [{ text: ACTION_LABEL[action], callback_data: `f:a:${action}` }])
        }
      }).catch(() => void 0);
      return;
    }
    return next();
  });
  bot.callbackQuery(/^f:t:(message|member_joined|join_request|channel_post|security_incident|config_change|manual)$/, async (ctx) => {
    if (await denyIfNotGroupStaff(deps, ctx, "flow")) return;
    const draft = await loadDraft(deps, ctx.from.id);
    if (!draft || draft.name === "") return ctx.answerCallbackQuery({ text: "Draft expired, use /flow", show_alert: true }).catch(() => void 0);
    const trigger = ctx.match[1];
    if (!isFlowTrigger(trigger)) return ctx.answerCallbackQuery({ text: "Unknown trigger" }).catch(() => void 0);
    await saveDraft(deps, ctx.from.id, ctx.chat?.id ?? 0, { ...draft, trigger });
    await ctx.answerCallbackQuery().catch(() => void 0);
    await ctx.editMessageText(
      `\u{1F500} Trigger: ${TRIGGER_LABEL[trigger]}

Step 3 \u2014 pick the action.`,
      {
        parse_mode: "HTML",
        reply_markup: {
          inline_keyboard: [
            ...Object.keys(ACTION_LABEL).map((action) => [{ text: ACTION_LABEL[action], callback_data: `f:a:${action}` }]),
            [{ text: "\u{1F3F7} Add a keyword filter", callback_data: "f:k" }]
          ]
        }
      }
    ).catch(() => void 0);
  });
  bot.callbackQuery("f:k", async (ctx) => {
    if (await denyIfNotGroupStaff(deps, ctx, "flow")) return;
    await ctx.answerCallbackQuery().catch(() => void 0);
    const current = await loadDraft(deps, ctx.from.id);
    if (!current) return ctx.answerCallbackQuery({ text: "Draft expired, use /flow", show_alert: true }).catch(() => void 0);
    await saveDraft(deps, ctx.from.id, ctx.chat?.id ?? 0, { ...current, step: "keyword" });
    await ctx.editMessageText("\u{1F3F7} Send keywords separated by commas. A message fires the workflow when it contains any of them.\n\n<i>/cancel to stop.</i>", { parse_mode: "HTML" }).catch(() => void 0);
  });
  bot.callbackQuery(/^f:a:(notify_owners|send_chat_message|insight_digest)$/, async (ctx) => {
    if (await denyIfNotGroupStaff(deps, ctx, "flow")) return;
    const draft = await loadDraft(deps, ctx.from.id);
    if (!draft || draft.name === "") return ctx.answerCallbackQuery({ text: "Draft expired, use /flow", show_alert: true }).catch(() => void 0);
    const action = ctx.match[1];
    if (!isActionKind(action)) return ctx.answerCallbackQuery({ text: "Unknown action" }).catch(() => void 0);
    await saveDraft(deps, ctx.from.id, ctx.chat?.id ?? 0, { ...draft, action });
    await ctx.answerCallbackQuery().catch(() => void 0);
    const conditions = draft.keywords.length > 0 ? { keywords: draft.keywords } : {};
    await ctx.editMessageText(
      [
        "\u{1F500} <b>PREVIEW</b>",
        "",
        `Name: <b>${escapeHtml(draft.name)}</b>`,
        `Trigger: ${TRIGGER_LABEL[draft.trigger]}`,
        `Conditions: ${draft.keywords.length ? `keywords ${escapeHtml(draft.keywords.join(", "))}` : "none"}`,
        `Action: ${ACTION_LABEL[action]}`,
        "",
        `<i>Saved disabled. Nothing runs until you enable it.</i>`,
        `<i>Conditions: ${escapeHtml(JSON.stringify(conditions))}</i>`
      ].join("\n"),
      {
        parse_mode: "HTML",
        reply_markup: {
          inline_keyboard: [
            [{ text: "\u{1F4BE} Save workflow", callback_data: "f:save" }],
            [{ text: "\u2716\uFE0F Cancel", callback_data: "f:l" }]
          ]
        }
      }
    ).catch(() => void 0);
  });
  bot.callbackQuery("f:save", async (ctx) => {
    if (await denyIfNotGroupStaff(deps, ctx, "flow")) return;
    const chatId = ctx.chat?.id;
    const draft = await loadDraft(deps, ctx.from.id);
    const store = repo();
    if (!chatId || !draft || draft.name === "" || !store) {
      return ctx.answerCallbackQuery({ text: "Draft expired, use /flow", show_alert: true }).catch(() => void 0);
    }
    const actions = [{ kind: draft.action, text: draft.name }];
    const conditions = draft.keywords.length > 0 ? { keywords: draft.keywords } : {};
    const created = await store.create({ chatId, name: draft.name, trigger: draft.trigger, conditions, actions, actorId: ctx.from.id });
    await clearDraft(deps, ctx.from.id, chatId);
    if (!created) {
      await ctx.answerCallbackQuery({ text: "Not saved", show_alert: true }).catch(() => void 0);
      await ctx.editMessageText("\u{1F500} Could not save the workflow. Nothing was created.").catch(() => void 0);
      return;
    }
    const verified = await store.get(created.id);
    await ctx.answerCallbackQuery({ text: verified ? "Saved disabled" : "Not verified" }).catch(() => void 0);
    if (!verified) {
      await ctx.editMessageText("\u{1F500} Saved but not readable back. Check /flow before enabling.").catch(() => void 0);
      return;
    }
    await ctx.editMessageText(`\u2705 Saved <b>${escapeHtml(verified.name)}</b> as DISABLED.

Enable it from the workflow view when you are ready.`, {
      parse_mode: "HTML",
      reply_markup: { inline_keyboard: [[{ text: "\u2699\uFE0F Open workflow", callback_data: `f:v:${verified.id}` }]] }
    }).catch(() => void 0);
  });
  bot.callbackQuery(/^f:v:([a-z0-9]+)$/, async (ctx) => {
    if (await denyIfNotGroupStaff(deps, ctx, "flow")) return;
    const store = repo();
    const workflow = store ? await store.get(ctx.match[1]) : null;
    if (!workflow || workflow.chatId !== ctx.chat?.id) {
      return ctx.answerCallbackQuery({ text: "Workflow not found in this chat", show_alert: true }).catch(() => void 0);
    }
    await ctx.answerCallbackQuery().catch(() => void 0);
    const history = store ? await store.history(workflow.id, 5) : [];
    const lines = [summary(workflow), ""];
    if (history.length === 0) lines.push("<i>No executions recorded.</i>");
    for (const run of history) lines.push(`${run.state} \xB7 ${escapeHtml(run.at.slice(0, 16))}${run.error ? `
<i>${escapeHtml(run.error)}</i>` : ""}`);
    await ctx.editMessageText(lines.join("\n"), {
      parse_mode: "HTML",
      reply_markup: {
        inline_keyboard: [
          [{ text: workflow.state === "ACTIVE" ? "\u23F8 Pause" : "\u25B6\uFE0F Enable", callback_data: workflow.state === "ACTIVE" ? `f:p:${workflow.id}` : `f:e:${workflow.id}` }],
          [{ text: "\u25B6\uFE0F Run now", callback_data: `f:r:${workflow.id}` }],
          [{ text: "\u{1F5D1} Delete", callback_data: `f:del:${workflow.id}` }],
          [{ text: "\u2B05\uFE0F Back", callback_data: "f:l" }]
        ]
      }
    }).catch(() => void 0);
  });
  bot.callbackQuery(/^f:e:([a-z0-9]+)$/, async (ctx) => {
    if (await denyIfNotGroupStaff(deps, ctx, "flow")) return;
    const store = repo();
    const workflow = store ? await store.get(ctx.match[1]) : null;
    if (!workflow || workflow.chatId !== ctx.chat?.id) return ctx.answerCallbackQuery({ text: "Not found", show_alert: true }).catch(() => void 0);
    const written = await store.setState(workflow.id, "ACTIVE", ctx.from.id);
    const verified = written ? await store.verifyState(workflow.id, "ACTIVE") : false;
    await ctx.answerCallbackQuery({ text: verified ? "Enabled" : "Not confirmed" }).catch(() => void 0);
    if (!verified) return;
    await ctx.editMessageText(`\u{1F7E2} <b>${escapeHtml(workflow.name)}</b> is ACTIVE.

It now runs on ${TRIGGER_LABEL[workflow.trigger]}.`, {
      parse_mode: "HTML",
      reply_markup: { inline_keyboard: [[{ text: "\u23F8 Pause", callback_data: `f:p:${workflow.id}` }], [{ text: "\u2B05\uFE0F Back", callback_data: "f:l" }]] }
    }).catch(() => void 0);
  });
  bot.callbackQuery(/^f:p:([a-z0-9]+)$/, async (ctx) => {
    if (await denyIfNotGroupStaff(deps, ctx, "flow")) return;
    const store = repo();
    const workflow = store ? await store.get(ctx.match[1]) : null;
    if (!workflow || workflow.chatId !== ctx.chat?.id) return ctx.answerCallbackQuery({ text: "Not found", show_alert: true }).catch(() => void 0);
    const written = await store.setState(workflow.id, "PAUSED", ctx.from.id);
    const verified = written ? await store.verifyState(workflow.id, "PAUSED") : false;
    await ctx.answerCallbackQuery({ text: verified ? "Paused" : "Not confirmed" }).catch(() => void 0);
    if (!verified) return;
    await ctx.editMessageText(`\u{1F7E0} <b>${escapeHtml(workflow.name)}</b> is PAUSED.`, {
      parse_mode: "HTML",
      reply_markup: { inline_keyboard: [[{ text: "\u25B6\uFE0F Enable", callback_data: `f:e:${workflow.id}` }], [{ text: "\u2B05\uFE0F Back", callback_data: "f:l" }]] }
    }).catch(() => void 0);
  });
  bot.callbackQuery(/^f:del:([a-z0-9]+)$/, async (ctx) => {
    if (await denyIfNotGroupStaff(deps, ctx, "flow")) return;
    const store = repo();
    const workflow = store ? await store.get(ctx.match[1]) : null;
    if (!workflow || workflow.chatId !== ctx.chat?.id) return ctx.answerCallbackQuery({ text: "Not found", show_alert: true }).catch(() => void 0);
    await ctx.answerCallbackQuery().catch(() => void 0);
    await ctx.editMessageText(`\u{1F5D1} Disable <b>${escapeHtml(workflow.name)}</b> permanently?

History stays in the run log.`, {
      parse_mode: "HTML",
      reply_markup: {
        inline_keyboard: [
          [{ text: "\u{1F5D1} Confirm", callback_data: `f:del2:${workflow.id}` }],
          [{ text: "\u2B05\uFE0F Cancel", callback_data: `f:v:${workflow.id}` }]
        ]
      }
    }).catch(() => void 0);
  });
  bot.callbackQuery(/^f:del2:([a-z0-9]+)$/, async (ctx) => {
    if (await denyIfNotGroupStaff(deps, ctx, "flow")) return;
    const store = repo();
    const workflow = store ? await store.get(ctx.match[1]) : null;
    if (!workflow) return ctx.answerCallbackQuery({ text: "Not found", show_alert: true }).catch(() => void 0);
    const written = await store.setState(workflow.id, "DISABLED", ctx.from.id);
    const verified = written ? await store.verifyState(workflow.id, "DISABLED") : false;
    await ctx.answerCallbackQuery({ text: verified ? "Disabled" : "Not confirmed" }).catch(() => void 0);
    await ctx.editMessageText(
      verified ? `\u26AB <b>${escapeHtml(workflow.name)}</b> is DISABLED.` : "\u{1F500} Could not disable that workflow.",
      { parse_mode: "HTML", reply_markup: { inline_keyboard: [[{ text: "\u2B05\uFE0F Back", callback_data: "f:l" }]] } }
    ).catch(() => void 0);
  });
  bot.callbackQuery("f:x", async (ctx) => {
    if (await denyIfNotGroupStaff(deps, ctx, "flow")) return;
    const chatId = ctx.chat?.id;
    const store = repo();
    if (!chatId || !store) return ctx.answerCallbackQuery({ text: "Unavailable", show_alert: true }).catch(() => void 0);
    const stopped = await store.emergencyStop(chatId, ctx.from.id);
    await ctx.answerCallbackQuery({ text: stopped > 0 ? `${stopped} stopped` : "Nothing was running" }).catch(() => void 0);
    await ctx.editMessageText(`\u{1F6D1} <b>Emergency stop</b>

Workflows disabled: ${stopped}`, {
      parse_mode: "HTML",
      reply_markup: { inline_keyboard: [[{ text: "\u2B05\uFE0F Back", callback_data: "f:l" }]] }
    }).catch(() => void 0);
  });
  bot.callbackQuery(/^f:r:([a-z0-9]+)$/, async (ctx) => {
    if (await denyIfNotGroupStaff(deps, ctx, "flow")) return;
    const store = repo();
    const workflow = store ? await store.get(ctx.match[1]) : null;
    const chatId = ctx.chat?.id;
    if (!workflow || !chatId || workflow.chatId !== chatId) {
      return ctx.answerCallbackQuery({ text: "Not found", show_alert: true }).catch(() => void 0);
    }
    const eventId = `manual:${ctx.update.update_id}`;
    if (await store.alreadyRan(workflow.id, eventId)) {
      return ctx.answerCallbackQuery({ text: "Already ran for this press", show_alert: true }).catch(() => void 0);
    }
    await ctx.answerCallbackQuery({ text: "Running\u2026" }).catch(() => void 0);
    const steps = [];
    let failure = "";
    const outcome = await deps.journal.run(
      {
        actionRef: newActionRef("flow"),
        updateId: Number(ctx.update.update_id ?? 0),
        actorId: ctx.from.id,
        chatId,
        engine: "flow",
        actionType: "flow.manual_run",
        args: { workflowId: workflow.id, trigger: workflow.trigger },
        risk: "material",
        authStatus: "group_staff",
        idempotencyKey: `flow:${workflow.id}:${eventId}`
      },
      async () => {
        for (const action of workflow.actions) {
          steps.push(action.kind);
          if (action.kind === "notify_owners") {
            for (const ownerId of deps.config.ownerIds.slice(0, 2)) {
              await ctx.api.sendMessage(ownerId, `\u{1F500} Manual run of <b>${escapeHtml(workflow.name)}</b> in <code>${chatId}</code>`, { parse_mode: "HTML" }).catch(() => void 0);
            }
          } else if (action.kind === "send_chat_message") {
            await ctx.api.sendMessage(chatId, `\u{1F500} ${escapeHtml(workflow.name)}`).catch(() => void 0);
          } else {
            const line = await digest(deps.analytics, chatId);
            await ctx.api.sendMessage(chatId, line, { parse_mode: "HTML" }).catch(() => void 0);
          }
        }
        return true;
      }
    );
    if (!outcome.ok) failure = "journal or action failed";
    await store.recordRun({
      workflowId: workflow.id,
      chatId,
      trigger: workflow.trigger,
      eventId,
      state: outcome.ok ? "COMPLETED" : outcome.state === "UNCERTAIN" ? "UNCERTAIN" : "FAILED",
      steps,
      error: failure
    });
    await store.markRun(workflow.id, workflow.runCount + 1);
    await ctx.editMessageText(
      outcome.ok ? `\u25B6\uFE0F Ran <b>${escapeHtml(workflow.name)}</b>

Steps: ${steps.join(", ")}` : `\u26A0\uFE0F Run of <b>${escapeHtml(workflow.name)}</b> did not complete. Check the journal; it will not be retried automatically.`,
      { parse_mode: "HTML", reply_markup: { inline_keyboard: [[{ text: "\u2B05\uFE0F Back", callback_data: "f:l" }]] } }
    ).catch(() => void 0);
  });
  void decide;
}
export {
  decodeDraft,
  registerFlowCommands
};
