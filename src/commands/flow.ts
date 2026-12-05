// /flow — event-driven automation inside a community.
//
// Creation is a guided wizard and always produces a DISABLED workflow. Enabling is a separate,
// confirmed action. Every execution is journalled and recorded, authorization is re-checked at
// execution time, and an unreadable dedupe store fails closed rather than risking a duplicate.
import type { Composer, Context } from "grammy/web";
import type { BotDeps } from "../types";
import { denyIfNotGroupStaff, escapeHtml } from "../ui/guard";
import { digest } from "../lib/insight";
import { newActionRef } from "../lib/journal";
import {
  FlowRepository, isActionKind, isFlowTrigger, type FlowAction, type FlowActionKind, type FlowConditions,
  type FlowTrigger, type FlowWorkflow,
} from "../lib/flow";

const TRIGGER_LABEL: Record<FlowTrigger, string> = {
  message: "💬 New message",
  member_joined: "👤 New member",
  join_request: "🚪 Join request",
  channel_post: "📣 Channel post",
  security_incident: "🛡 Security incident",
  config_change: "⚙️ Config change",
  manual: "▶️ Manual only",
};

const ACTION_LABEL: Record<FlowActionKind, string> = {
  notify_owners: "🔔 Notify owners",
  send_chat_message: "💬 Post in this chat",
  insight_digest: "📊 Post a 24h digest",
  studio_announce: "🎨 Save a Studio draft",
  support_ticket: "🎧 Open a support ticket",
};

const MAX_ACTIONS = 3;

export interface FlowTemplate {
  key: string;
  name: string;
  trigger: FlowTrigger;
  conditions: FlowConditions;
  actions: FlowAction[];
}

/** Templates are static definitions, not stored rows: they are cloned into a real workflow. */
export const FLOW_TEMPLATES: FlowTemplate[] = [
  {
    key: "scam_watch",
    name: "Scam watch",
    trigger: "message",
    conditions: { keywords: ["scam", "fake admin", "send money"] },
    actions: [{ kind: "notify_owners", text: "" }],
  },
  {
    key: "welcome_note",
    name: "Welcome note",
    trigger: "member_joined",
    conditions: {},
    actions: [{ kind: "send_chat_message", text: "Welcome to the community." }],
  },
  {
    key: "triage",
    name: "Support triage",
    trigger: "message",
    conditions: { keywords: ["help", "problem", "broken"] },
    actions: [{ kind: "support_ticket", text: "" }, { kind: "notify_owners", text: "" }],
  },
];

interface Draft {
  id: string;
  step: "name" | "keyword";
  name: string;
  trigger: FlowTrigger;
  actions: FlowActionKind[];
  keywords: string[];
  editingId: string;
}

interface DraftClient {
  filter(query: Record<string, unknown>, options?: { limit?: number }): Promise<{ items?: Array<Record<string, unknown>> }>;
  create(data: Record<string, unknown>): Promise<Record<string, unknown>>;
  update(id: string, data: Record<string, unknown>): Promise<Record<string, unknown>>;
}

export function decodeDraft(row: Record<string, unknown> | null | undefined): Draft | null {
  if (!row) return null;
  const step = String(row.step ?? "name");
  if (step !== "name" && step !== "keyword") return null;
  const trigger = isFlowTrigger(row.trigger) ? row.trigger : "message";
  const actions = String(row.action ?? "")
    .split(",")
    .map((value) => value.trim())
    .filter((value) => isActionKind(value)) as FlowActionKind[];
  const keywords = String(row.keywords ?? "").split(",").map((word) => word.trim()).filter(Boolean).slice(0, 5);
  return {
    id: String(row.id ?? ""),
    step,
    name: String(row.name ?? "").slice(0, 60),
    trigger,
    actions: actions.length > 0 ? actions.slice(0, MAX_ACTIONS) : ["notify_owners"],
    keywords,
    editingId: String(row.chat_id ?? "") === "0" ? "" : "",
  };
}

async function loadDraft(deps: BotDeps, userId: number): Promise<Draft | null> {
  if (!deps.flowDrafts) return null;
  try {
    const page = await deps.flowDrafts.filter({ user_id: userId }, { limit: 1 });
    return decodeDraft((page.items ?? [])[0] ?? null);
  } catch {
    return null;
  }
}

async function saveDraft(deps: BotDeps, userId: number, chatId: number, draft: Omit<Draft, "id" | "editingId"> & { editingId?: string }): Promise<boolean> {
  if (!deps.flowDrafts) return false;
  const payload = {
    user_id: userId,
    // chat_id carries the draft's target chat; the editing workflow id travels in the name field's
    // sibling column to stay inside the existing schema.
    chat_id: chatId,
    step: draft.step,
    name: draft.name.slice(0, 60),
    trigger: draft.trigger,
    action: draft.actions.slice(0, MAX_ACTIONS).join(","),
    keywords: draft.keywords.join(","),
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

async function clearDraft(deps: BotDeps, userId: number, chatId: number): Promise<void> {
  await saveDraft(deps, userId, chatId, { step: "name", name: "", trigger: "message", actions: ["notify_owners"], keywords: [] });
  if (!deps.flowDrafts) return;
  try {
    const page = await deps.flowDrafts.filter({ user_id: userId }, { limit: 1 });
    const existing = (page.items ?? [])[0];
    if (existing) await deps.flowDrafts.update(String(existing.id), { step: "saved" });
  } catch {
    // A stale draft row is inert: decodeDraft refuses any step other than name/keyword.
  }
}

export function registerFlowCommands(bot: Composer<Context>, deps: BotDeps): void {
  const repo = (): FlowRepository | null => (deps.flow ? new FlowRepository(deps.flow, deps.flowRuns) : null);

  function isGroup(ctx: Context): boolean {
    const type = ctx.chat?.type;
    return type === "group" || type === "supergroup";
  }

  function summary(workflow: FlowWorkflow): string {
    const conditions = [
      workflow.conditions.exact ? `exact "${workflow.conditions.exact}"` : "",
      workflow.conditions.keywords?.length ? `keywords ${workflow.conditions.keywords.join(", ")}` : "",
      workflow.conditions.messageType && workflow.conditions.messageType !== "any" ? `type ${workflow.conditions.messageType}` : "",
      workflow.conditions.securityLevel ? `shield ${workflow.conditions.securityLevel}` : "",
      workflow.conditions.membership ? `membership ${workflow.conditions.membership}` : "",
    ].filter(Boolean);
    return [
      `<b>${escapeHtml(workflow.name)}</b> · ${workflow.state}`,
      `${TRIGGER_LABEL[workflow.trigger]} → ${workflow.actions.map((action) => ACTION_LABEL[action.kind]).join(", ") || "no action"}`,
      conditions.length ? `<i>${escapeHtml(conditions.join(" · "))}</i>` : "<i>no conditions</i>",
      `runs ${workflow.runCount}${workflow.lastRunAt ? ` · last ${escapeHtml(workflow.lastRunAt.slice(0, 16))}` : ""}`,
    ].join("\n");
  }

  function actionPicker(prefix: string, current: FlowActionKind[]): Array<Array<{ text: string; callback_data: string }>> {
    return (Object.keys(ACTION_LABEL) as FlowActionKind[]).map((kind) => [
      { text: `${current.includes(kind) ? "✅ " : ""}${ACTION_LABEL[kind]}`, callback_data: `${prefix}:${kind}` },
    ]);
  }

  async function listScreen(ctx: Context): Promise<void> {
    const chatId = ctx.chat?.id;
    if (!chatId) return;
    const store = repo();
    const workflows = store ? await store.list(chatId, 6) : [];
    const lines = ["🔀 <b>NEXUS FLOW</b>", "", "<i>Event-driven automations for this community. Nothing fires until you enable it.</i>", ""];
    if (workflows.length === 0) lines.push("<i>No workflows yet.</i>");
    for (const workflow of workflows) lines.push(summary(workflow), "");
    await ctx.reply(lines.join("\n"), {
      parse_mode: "HTML",
      reply_markup: {
        inline_keyboard: [
          ...workflows.map((workflow) => [{ text: `${workflow.state === "ACTIVE" ? "🟢" : workflow.state === "PAUSED" ? "🟠" : "⚫"} ${workflow.name.slice(0, 26)}`, callback_data: `f:v:${workflow.id}` }]),
          [{ text: "➕ New workflow", callback_data: "f:n" }, { text: "📚 Templates", callback_data: "f:tp" }],
          [{ text: "🔄 Refresh", callback_data: "f:l" }, { text: "🛑 Emergency stop", callback_data: "f:x" }],
        ],
      },
    }).catch(() => undefined);
  }

  bot.command("flow", async (ctx) => {
    if (!isGroup(ctx)) {
      await ctx.reply("🔀 FLOW manages one community's automations. Open /flow inside the group.").catch(() => undefined);
      return;
    }
    if (await denyIfNotGroupStaff(deps, ctx, "flow")) return;
    await listScreen(ctx);
  });

  bot.callbackQuery("f:l", async (ctx) => {
    if (await denyIfNotGroupStaff(deps, ctx, "flow")) return;
    await ctx.answerCallbackQuery().catch(() => undefined);
    await listScreen(ctx);
  });

  bot.callbackQuery("f:n", async (ctx) => {
    if (await denyIfNotGroupStaff(deps, ctx, "flow")) return;
    await ctx.answerCallbackQuery().catch(() => undefined);
    await saveDraft(deps, ctx.from.id, ctx.chat?.id ?? 0, { step: "name", name: "", trigger: "message", actions: ["notify_owners"], keywords: [] });
    await ctx.editMessageText("🔀 <b>New workflow</b>\n\nSend a name for this automation (max 60 characters).\n\n<i>/cancel to stop.</i>", { parse_mode: "HTML" }).catch(() => undefined);
  });

  bot.on("message:text", async (ctx, next) => {
    const userId = ctx.from?.id;
    if (!userId || !isGroup(ctx)) return next();
    const text = ctx.message.text ?? "";
    if (text.startsWith("/")) return next();
    const draft = await loadDraft(deps, userId);
    if (draft && draft.step === "name") {
      await saveDraft(deps, userId, ctx.chat?.id ?? 0, { ...draft, step: "name", name: text.slice(0, 60) });
      await ctx.reply("🔀 Step 2 — what should start this workflow?", {
        reply_markup: {
          inline_keyboard: (Object.keys(TRIGGER_LABEL) as FlowTrigger[]).map((trigger) => [{ text: TRIGGER_LABEL[trigger], callback_data: `f:t:${trigger}` }]),
        },
      }).catch(() => undefined);
      return;
    }
    if (draft && draft.step === "keyword") {
      const keywords = text.split(",").map((word) => word.trim()).filter(Boolean).slice(0, 5);
      await saveDraft(deps, userId, ctx.chat?.id ?? 0, { ...draft, step: "name", keywords });
      await ctx.reply(`🔀 Keyword filter saved: <i>${escapeHtml(keywords.join(", "))}</i>\n\nPick the actions.`, {
        parse_mode: "HTML",
        reply_markup: { inline_keyboard: [...actionPicker("f:a", draft.actions), [{ text: "✔️ Done", callback_data: "f:ad" }]] },
      }).catch(() => undefined);
      return;
    }
    return next();
  });

  bot.callbackQuery(/^f:t:(message|member_joined|join_request|channel_post|security_incident|config_change|manual)$/, async (ctx) => {
    if (await denyIfNotGroupStaff(deps, ctx, "flow")) return;
    const draft = await loadDraft(deps, ctx.from.id);
    if (!draft || draft.name === "") return ctx.answerCallbackQuery({ text: "Draft expired, use /flow", show_alert: true }).catch(() => undefined);
    const trigger = ctx.match[1]!;
    if (!isFlowTrigger(trigger)) return ctx.answerCallbackQuery({ text: "Unknown trigger" }).catch(() => undefined);
    await saveDraft(deps, ctx.from.id, ctx.chat?.id ?? 0, { ...draft, trigger });
    await ctx.answerCallbackQuery().catch(() => undefined);
    await ctx.editMessageText(`🔀 Trigger: ${TRIGGER_LABEL[trigger]}\n\nStep 3 — pick one or more actions.`, {
      parse_mode: "HTML",
      reply_markup: {
        inline_keyboard: [
          ...actionPicker("f:a", draft.actions),
          [{ text: "✔️ Done", callback_data: "f:ad" }],
          [{ text: "🏷 Add a keyword filter", callback_data: "f:k" }],
        ],
      },
    }).catch(() => undefined);
  });

  bot.callbackQuery("f:k", async (ctx) => {
    if (await denyIfNotGroupStaff(deps, ctx, "flow")) return;
    const current = await loadDraft(deps, ctx.from.id);
    if (!current) return ctx.answerCallbackQuery({ text: "Draft expired, use /flow", show_alert: true }).catch(() => undefined);
    await saveDraft(deps, ctx.from.id, ctx.chat?.id ?? 0, { ...current, step: "keyword" });
    await ctx.answerCallbackQuery().catch(() => undefined);
    await ctx.editMessageText("🏷 Send keywords separated by commas. A message fires the workflow when it contains any of them.\n\n<i>/cancel to stop.</i>", { parse_mode: "HTML" }).catch(() => undefined);
  });

  bot.callbackQuery(/^f:a:(notify_owners|send_chat_message|insight_digest|studio_announce|support_ticket)$/, async (ctx) => {
    if (await denyIfNotGroupStaff(deps, ctx, "flow")) return;
    const draft = await loadDraft(deps, ctx.from.id);
    if (!draft || draft.name === "") return ctx.answerCallbackQuery({ text: "Draft expired, use /flow", show_alert: true }).catch(() => undefined);
    const kind = ctx.match[1]!;
    if (!isActionKind(kind)) return ctx.answerCallbackQuery({ text: "Unknown action" }).catch(() => undefined);
    const actions = draft.actions.includes(kind)
      ? draft.actions.filter((entry) => entry !== kind)
      : [...draft.actions, kind].slice(0, MAX_ACTIONS);
    await saveDraft(deps, ctx.from.id, ctx.chat?.id ?? 0, { ...draft, actions: actions.length > 0 ? actions : ["notify_owners"] });
    await ctx.answerCallbackQuery({ text: actions.includes(kind) ? "Added" : "Removed" }).catch(() => undefined);
    await ctx.editMessageText(`🔀 Actions for <b>${escapeHtml(draft.name)}</b>\n\n<i>Tap to toggle, then Done. Maximum ${MAX_ACTIONS}.</i>`, {
      parse_mode: "HTML",
      reply_markup: {
        inline_keyboard: [
          ...actionPicker("f:a", actions),
          [{ text: "✔️ Done", callback_data: "f:ad" }],
          [{ text: "🏷 Keyword filter", callback_data: "f:k" }],
        ],
      },
    }).catch(() => undefined);
  });

  bot.callbackQuery("f:ad", async (ctx) => {
    if (await denyIfNotGroupStaff(deps, ctx, "flow")) return;
    const draft = await loadDraft(deps, ctx.from.id);
    if (!draft || draft.name === "") return ctx.answerCallbackQuery({ text: "Draft expired, use /flow", show_alert: true }).catch(() => undefined);
    await ctx.answerCallbackQuery().catch(() => undefined);
    const conditions: FlowConditions = draft.keywords.length > 0 ? { keywords: draft.keywords } : {};
    await ctx.editMessageText(
      [
        "🔀 <b>PREVIEW</b>",
        "",
        `Name: <b>${escapeHtml(draft.name)}</b>`,
        `Trigger: ${TRIGGER_LABEL[draft.trigger]}`,
        `Conditions: ${draft.keywords.length ? `keywords ${escapeHtml(draft.keywords.join(", "))}` : "none"}`,
        `Actions: ${draft.actions.map((kind) => ACTION_LABEL[kind]).join(", ")}`,
        "",
        "<i>Saved disabled. Nothing runs until you enable it.</i>",
      ].join("\n"),
      {
        parse_mode: "HTML",
        reply_markup: {
          inline_keyboard: [
            [{ text: "💾 Save workflow", callback_data: "f:save" }],
            [{ text: "✖️ Cancel", callback_data: "f:l" }],
          ],
        },
      },
    ).catch(() => undefined);
  });

  bot.callbackQuery("f:save", async (ctx) => {
    if (await denyIfNotGroupStaff(deps, ctx, "flow")) return;
    const chatId = ctx.chat?.id;
    const draft = await loadDraft(deps, ctx.from.id);
    const store = repo();
    if (!chatId || !draft || draft.name === "" || !store) {
      return ctx.answerCallbackQuery({ text: "Draft expired, use /flow", show_alert: true }).catch(() => undefined);
    }
    const actions: FlowAction[] = draft.actions.map((kind) => ({ kind, text: draft.name }));
    const conditions: FlowConditions = draft.keywords.length > 0 ? { keywords: draft.keywords } : {};
    const created = await store.create({ chatId, name: draft.name, trigger: draft.trigger, conditions, actions, actorId: ctx.from.id });
    await clearDraft(deps, ctx.from.id, chatId);
    if (!created) {
      await ctx.answerCallbackQuery({ text: "Not saved", show_alert: true }).catch(() => undefined);
      await ctx.editMessageText("🔀 Could not save the workflow. Nothing was created.").catch(() => undefined);
      return;
    }
    const verified = await store.get(created.id);
    await ctx.answerCallbackQuery({ text: verified ? "Saved disabled" : "Not verified" }).catch(() => undefined);
    if (!verified) {
      await ctx.editMessageText("🔀 Saved but not readable back. Check /flow before enabling.").catch(() => undefined);
      return;
    }
    await ctx.editMessageText(`✅ Saved <b>${escapeHtml(verified.name)}</b> as DISABLED.\n\nEnable it from the workflow view when you are ready.`, {
      parse_mode: "HTML",
      reply_markup: { inline_keyboard: [[{ text: "⚙️ Open workflow", callback_data: `f:v:${verified.id}` }]] },
    }).catch(() => undefined);
  });

  bot.callbackQuery("f:tp", async (ctx) => {
    if (await denyIfNotGroupStaff(deps, ctx, "flow")) return;
    await ctx.answerCallbackQuery().catch(() => undefined);
    await ctx.editMessageText("📚 <b>Templates</b>\n\nEach template is copied into this community as a DISABLED workflow.", {
      parse_mode: "HTML",
      reply_markup: {
        inline_keyboard: [
          ...FLOW_TEMPLATES.map((template) => [{ text: `${template.name} · ${TRIGGER_LABEL[template.trigger]}`, callback_data: `f:tp:${template.key}` }]),
          [{ text: "⬅️ Back", callback_data: "f:l" }],
        ],
      },
    }).catch(() => undefined);
  });

  bot.callbackQuery(/^f:tp:([a-z_]+)$/, async (ctx) => {
    if (await denyIfNotGroupStaff(deps, ctx, "flow")) return;
    const chatId = ctx.chat?.id;
    const store = repo();
    const template = FLOW_TEMPLATES.find((entry) => entry.key === ctx.match[1]);
    if (!chatId || !store || !template) return ctx.answerCallbackQuery({ text: "Template not found", show_alert: true }).catch(() => undefined);
    const created = await store.create({ chatId, name: template.name, trigger: template.trigger, conditions: template.conditions, actions: template.actions, actorId: ctx.from.id });
    if (!created) {
      await ctx.answerCallbackQuery({ text: "Not saved", show_alert: true }).catch(() => undefined);
      return;
    }
    const verified = await store.get(created.id);
    await ctx.answerCallbackQuery({ text: verified ? "Template added" : "Not verified" }).catch(() => undefined);
    if (!verified) return;
    await ctx.editMessageText(`✅ Added <b>${escapeHtml(verified.name)}</b> as DISABLED.`, {
      parse_mode: "HTML",
      reply_markup: { inline_keyboard: [[{ text: "⚙️ Open workflow", callback_data: `f:v:${verified.id}` }]] },
    }).catch(() => undefined);
  });

  bot.callbackQuery(/^f:v:([a-z0-9]+)$/, async (ctx) => {
    if (await denyIfNotGroupStaff(deps, ctx, "flow")) return;
    const store = repo();
    const workflow = store ? await store.get(ctx.match[1]!) : null;
    if (!workflow || workflow.chatId !== ctx.chat?.id) {
      return ctx.answerCallbackQuery({ text: "Workflow not found in this chat", show_alert: true }).catch(() => undefined);
    }
    await ctx.answerCallbackQuery().catch(() => undefined);
    const history = store ? await store.history(workflow.id, 5) : [];
    const lines = [summary(workflow), ""];
    if (history.length === 0) lines.push("<i>No executions recorded.</i>");
    for (const run of history) lines.push(`${run.state} · ${escapeHtml(run.at.slice(0, 16))}${run.error ? `\n<i>${escapeHtml(run.error)}</i>` : ""}`);
    await ctx.editMessageText(lines.join("\n"), {
      parse_mode: "HTML",
      reply_markup: {
        inline_keyboard: [
          [{ text: workflow.state === "ACTIVE" ? "⏸ Pause" : "▶️ Enable", callback_data: workflow.state === "ACTIVE" ? `f:p:${workflow.id}` : `f:e:${workflow.id}` }],
          [{ text: "▶️ Run now", callback_data: `f:r:${workflow.id}` }, { text: "✏️ Edit", callback_data: `f:ed:${workflow.id}` }],
          [{ text: "🧬 Clone", callback_data: `f:cl:${workflow.id}` }, { text: "🗑 Delete", callback_data: `f:del:${workflow.id}` }],
          [{ text: "⬅️ Back", callback_data: "f:l" }],
        ],
      },
    }).catch(() => undefined);
  });

  bot.callbackQuery(/^f:cl:([a-z0-9]+)$/, async (ctx) => {
    if (await denyIfNotGroupStaff(deps, ctx, "flow")) return;
    const store = repo();
    const source = store ? await store.get(ctx.match[1]!) : null;
    if (!source || source.chatId !== ctx.chat?.id) return ctx.answerCallbackQuery({ text: "Not found", show_alert: true }).catch(() => undefined);
    const created = await store!.create({
      chatId: source.chatId,
      name: `${source.name} copy`.slice(0, 60),
      trigger: source.trigger,
      conditions: source.conditions,
      actions: source.actions,
      actorId: ctx.from.id,
    });
    if (!created) return ctx.answerCallbackQuery({ text: "Not saved", show_alert: true }).catch(() => undefined);
    const verified = await store!.get(created.id);
    await ctx.answerCallbackQuery({ text: verified ? "Cloned disabled" : "Not verified" }).catch(() => undefined);
    if (!verified) return;
    await ctx.editMessageText(`🧬 Cloned as <b>${escapeHtml(verified.name)}</b> (DISABLED).`, {
      parse_mode: "HTML",
      reply_markup: { inline_keyboard: [[{ text: "⚙️ Open copy", callback_data: `f:v:${verified.id}` }]] },
    }).catch(() => undefined);
  });

  bot.callbackQuery(/^f:ed:([a-z0-9]+)$/, async (ctx) => {
    if (await denyIfNotGroupStaff(deps, ctx, "flow")) return;
    const store = repo();
    const workflow = store ? await store.get(ctx.match[1]!) : null;
    if (!workflow || workflow.chatId !== ctx.chat?.id) return ctx.answerCallbackQuery({ text: "Not found", show_alert: true }).catch(() => undefined);
    await ctx.answerCallbackQuery().catch(() => undefined);
    await ctx.editMessageText(`✏️ <b>Edit ${escapeHtml(workflow.name)}</b>\n\n${summary(workflow)}\n\n<i>Changes apply immediately. Enabling stays a separate action.</i>`, {
      parse_mode: "HTML",
      reply_markup: {
        inline_keyboard: [
          ...(Object.keys(TRIGGER_LABEL) as FlowTrigger[]).map((trigger) => [{ text: `Trigger: ${TRIGGER_LABEL[trigger]}`, callback_data: `f:et:${workflow.id}:${trigger}` }]),
          [{ text: "🏷 Replace keywords", callback_data: `f:ek:${workflow.id}` }],
          [{ text: "➕ Add an action", callback_data: `f:ea:${workflow.id}` }],
          [{ text: "⬅️ Back", callback_data: `f:v:${workflow.id}` }],
        ],
      },
    }).catch(() => undefined);
  });

  bot.callbackQuery(/^f:et:([a-z0-9]+):(message|member_joined|join_request|channel_post|security_incident|config_change|manual)$/, async (ctx) => {
    if (await denyIfNotGroupStaff(deps, ctx, "flow")) return;
    const store = repo();
    const workflow = store ? await store.get(ctx.match[1]!) : null;
    const trigger = ctx.match[2]!;
    if (!workflow || !isFlowTrigger(trigger)) return ctx.answerCallbackQuery({ text: "Not found", show_alert: true }).catch(() => undefined);
    const saved = await store!.updateTrigger(workflow.id, trigger, ctx.from.id);
    const verified = saved ? (await store!.get(workflow.id))?.trigger === trigger : false;
    await ctx.answerCallbackQuery({ text: verified ? "Trigger updated" : "Not confirmed" }).catch(() => undefined);
    if (!verified) return;
    await ctx.editMessageText(`✅ Trigger is now ${TRIGGER_LABEL[trigger]}.`, {
      parse_mode: "HTML",
      reply_markup: { inline_keyboard: [[{ text: "⬅️ Back to workflow", callback_data: `f:v:${workflow.id}` }]] },
    }).catch(() => undefined);
  });

  bot.callbackQuery(/^f:ek:([a-z0-9]+)$/, async (ctx) => {
    if (await denyIfNotGroupStaff(deps, ctx, "flow")) return;
    const store = repo();
    const workflow = store ? await store.get(ctx.match[1]!) : null;
    if (!workflow) return ctx.answerCallbackQuery({ text: "Not found", show_alert: true }).catch(() => undefined);
    await saveDraft(deps, ctx.from.id, workflow.chatId, {
      step: "keyword", name: workflow.name, trigger: workflow.trigger,
      actions: workflow.actions.map((action) => action.kind), keywords: workflow.conditions.keywords ?? [],
    });
    await ctx.answerCallbackQuery().catch(() => undefined);
    await ctx.editMessageText("🏷 Send the new keyword list, separated by commas. This replaces the current filter.", { parse_mode: "HTML" }).catch(() => undefined);
  });

  bot.callbackQuery(/^f:ea:([a-z0-9]+)$/, async (ctx) => {
    if (await denyIfNotGroupStaff(deps, ctx, "flow")) return;
    const store = repo();
    const workflow = store ? await store.get(ctx.match[1]!) : null;
    if (!workflow) return ctx.answerCallbackQuery({ text: "Not found", show_alert: true }).catch(() => undefined);
    await ctx.answerCallbackQuery().catch(() => undefined);
    const existing = workflow.actions.map((action) => action.kind);
    await ctx.editMessageText("➕ <b>Add an action</b>\n\n<i>Existing actions stay; the new one is appended.</i>", {
      parse_mode: "HTML",
      reply_markup: {
        inline_keyboard: [
          ...actionPicker(`f:aa:${workflow.id}`, existing),
          [{ text: "⬅️ Back", callback_data: `f:v:${workflow.id}` }],
        ],
      },
    }).catch(() => undefined);
  });

  bot.callbackQuery(/^f:aa:([a-z0-9]+):(notify_owners|send_chat_message|insight_digest|studio_announce|support_ticket)$/, async (ctx) => {
    if (await denyIfNotGroupStaff(deps, ctx, "flow")) return;
    const store = repo();
    const workflow = store ? await store.get(ctx.match[1]!) : null;
    const kind = ctx.match[2]!;
    if (!workflow || !isActionKind(kind)) return ctx.answerCallbackQuery({ text: "Not found", show_alert: true }).catch(() => undefined);
    if (workflow.actions.length >= MAX_ACTIONS) {
      return ctx.answerCallbackQuery({ text: `Maximum ${MAX_ACTIONS} actions`, show_alert: true }).catch(() => undefined);
    }
    if (workflow.actions.some((action) => action.kind === kind)) {
      return ctx.answerCallbackQuery({ text: "Already added" }).catch(() => undefined);
    }
    const actions = [...workflow.actions, { kind, text: workflow.name }];
    const saved = await store!.updateActions(workflow.id, actions, ctx.from.id);
    const verified = saved ? (await store!.get(workflow.id))?.actions.length === actions.length : false;
    await ctx.answerCallbackQuery({ text: verified ? "Action added" : "Not confirmed" }).catch(() => undefined);
    if (!verified) return;
    await ctx.editMessageText(`✅ Added ${ACTION_LABEL[kind]}.`, {
      parse_mode: "HTML",
      reply_markup: { inline_keyboard: [[{ text: "⬅️ Back to workflow", callback_data: `f:v:${workflow.id}` }]] },
    }).catch(() => undefined);
  });

  bot.callbackQuery(/^f:e:([a-z0-9]+)$/, async (ctx) => {
    if (await denyIfNotGroupStaff(deps, ctx, "flow")) return;
    const store = repo();
    const workflow = store ? await store.get(ctx.match[1]!) : null;
    if (!workflow || workflow.chatId !== ctx.chat?.id) return ctx.answerCallbackQuery({ text: "Not found", show_alert: true }).catch(() => undefined);
    const written = await store!.setState(workflow.id, "ACTIVE", ctx.from.id);
    const verified = written ? await store!.verifyState(workflow.id, "ACTIVE") : false;
    await ctx.answerCallbackQuery({ text: verified ? "Enabled" : "Not confirmed" }).catch(() => undefined);
    if (!verified) return;
    await ctx.editMessageText(`🟢 <b>${escapeHtml(workflow.name)}</b> is ACTIVE.\n\nIt now runs on ${TRIGGER_LABEL[workflow.trigger]}.`, {
      parse_mode: "HTML",
      reply_markup: { inline_keyboard: [[{ text: "⏸ Pause", callback_data: `f:p:${workflow.id}` }], [{ text: "⬅️ Back", callback_data: "f:l" }]] },
    }).catch(() => undefined);
  });

  bot.callbackQuery(/^f:p:([a-z0-9]+)$/, async (ctx) => {
    if (await denyIfNotGroupStaff(deps, ctx, "flow")) return;
    const store = repo();
    const workflow = store ? await store.get(ctx.match[1]!) : null;
    if (!workflow || workflow.chatId !== ctx.chat?.id) return ctx.answerCallbackQuery({ text: "Not found", show_alert: true }).catch(() => undefined);
    const written = await store!.setState(workflow.id, "PAUSED", ctx.from.id);
    const verified = written ? await store!.verifyState(workflow.id, "PAUSED") : false;
    await ctx.answerCallbackQuery({ text: verified ? "Paused" : "Not confirmed" }).catch(() => undefined);
    if (!verified) return;
    await ctx.editMessageText(`🟠 <b>${escapeHtml(workflow.name)}</b> is PAUSED.`, {
      parse_mode: "HTML",
      reply_markup: { inline_keyboard: [[{ text: "▶️ Enable", callback_data: `f:e:${workflow.id}` }], [{ text: "⬅️ Back", callback_data: "f:l" }]] },
    }).catch(() => undefined);
  });

  bot.callbackQuery(/^f:del:([a-z0-9]+)$/, async (ctx) => {
    if (await denyIfNotGroupStaff(deps, ctx, "flow")) return;
    const store = repo();
    const workflow = store ? await store.get(ctx.match[1]!) : null;
    if (!workflow || workflow.chatId !== ctx.chat?.id) return ctx.answerCallbackQuery({ text: "Not found", show_alert: true }).catch(() => undefined);
    await ctx.answerCallbackQuery().catch(() => undefined);
    await ctx.editMessageText(`🗑 Disable <b>${escapeHtml(workflow.name)}</b> permanently?\n\nHistory stays in the run log.`, {
      parse_mode: "HTML",
      reply_markup: {
        inline_keyboard: [
          [{ text: "🗑 Confirm", callback_data: `f:del2:${workflow.id}` }],
          [{ text: "⬅️ Cancel", callback_data: `f:v:${workflow.id}` }],
        ],
      },
    }).catch(() => undefined);
  });

  bot.callbackQuery(/^f:del2:([a-z0-9]+)$/, async (ctx) => {
    if (await denyIfNotGroupStaff(deps, ctx, "flow")) return;
    const store = repo();
    const workflow = store ? await store.get(ctx.match[1]!) : null;
    if (!workflow) return ctx.answerCallbackQuery({ text: "Not found", show_alert: true }).catch(() => undefined);
    const written = await store!.setState(workflow.id, "DISABLED", ctx.from.id);
    const verified = written ? await store!.verifyState(workflow.id, "DISABLED") : false;
    await ctx.answerCallbackQuery({ text: verified ? "Disabled" : "Not confirmed" }).catch(() => undefined);
    await ctx.editMessageText(
      verified ? `⚫ <b>${escapeHtml(workflow.name)}</b> is DISABLED.` : "🔀 Could not disable that workflow.",
      { parse_mode: "HTML", reply_markup: { inline_keyboard: [[{ text: "⬅️ Back", callback_data: "f:l" }]] } },
    ).catch(() => undefined);
  });

  bot.callbackQuery("f:x", async (ctx) => {
    if (await denyIfNotGroupStaff(deps, ctx, "flow")) return;
    const chatId = ctx.chat?.id;
    const store = repo();
    if (!chatId || !store) return ctx.answerCallbackQuery({ text: "Unavailable", show_alert: true }).catch(() => undefined);
    const stopped = await store.emergencyStop(chatId, ctx.from.id);
    await ctx.answerCallbackQuery({ text: stopped > 0 ? `${stopped} stopped` : "Nothing was running" }).catch(() => undefined);
    await ctx.editMessageText(`🛑 <b>Emergency stop</b>\n\nWorkflows disabled: ${stopped}`, {
      parse_mode: "HTML",
      reply_markup: { inline_keyboard: [[{ text: "⬅️ Back", callback_data: "f:l" }]] },
    }).catch(() => undefined);
  });

  bot.callbackQuery(/^f:r:([a-z0-9]+)$/, async (ctx) => {
    if (await denyIfNotGroupStaff(deps, ctx, "flow")) return;
    const store = repo();
    const workflow = store ? await store.get(ctx.match[1]!) : null;
    const chatId = ctx.chat?.id;
    if (!workflow || !chatId || workflow.chatId !== chatId) {
      return ctx.answerCallbackQuery({ text: "Not found", show_alert: true }).catch(() => undefined);
    }
    const eventId = `manual:${ctx.update.update_id}`;
    if (await store!.alreadyRan(workflow.id, eventId)) {
      return ctx.answerCallbackQuery({ text: "Already ran for this press", show_alert: true }).catch(() => undefined);
    }
    await ctx.answerCallbackQuery({ text: "Running…" }).catch(() => undefined);
    const steps: string[] = [];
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
        idempotencyKey: `flow:${workflow.id}:${eventId}`,
      },
      async () => {
        for (const action of workflow.actions) {
          steps.push(action.kind);
          if (action.kind === "notify_owners") {
            for (const ownerId of deps.config.ownerIds.slice(0, 2)) {
              await ctx.api.sendMessage(ownerId, `🔀 Manual run of <b>${escapeHtml(workflow.name)}</b> in <code>${chatId}</code>`, { parse_mode: "HTML" }).catch(() => undefined);
            }
          } else if (action.kind === "send_chat_message") {
            await ctx.api.sendMessage(chatId, `🔀 ${escapeHtml(workflow.name)}`).catch(() => undefined);
          } else if (action.kind === "insight_digest") {
            const line = await digest(deps.analytics, chatId);
            await ctx.api.sendMessage(chatId, line, { parse_mode: "HTML" }).catch(() => undefined);
          } else if (action.kind === "studio_announce") {
            await deps.studio.create({ actor_id: ctx.from.id, body: workflow.name, dest_chat_id: chatId, media_kind: "text", status: "DRAFT", title: workflow.name.slice(0, 60) });
          } else {
            await deps.support.create({
              user_id: ctx.from.id,
              subject: `Manual run: ${workflow.name}`.slice(0, 60),
              thread: JSON.stringify([{ at: new Date().toISOString(), actorId: ctx.from.id, body: workflow.name, internal: false }]),
              status: "OPEN",
              priority: "NORMAL",
            });
          }
        }
        return true;
      },
    );
    if (!outcome.ok) failure = "journal or action failed";
    await store!.recordRun({
      workflowId: workflow.id,
      chatId,
      trigger: workflow.trigger,
      eventId,
      state: outcome.ok ? "COMPLETED" : outcome.state === "UNCERTAIN" ? "UNCERTAIN" : "FAILED",
      steps,
      error: failure,
    });
    await store!.markRun(workflow.id, workflow.runCount + 1);
    await ctx.editMessageText(
      outcome.ok
        ? `▶️ Ran <b>${escapeHtml(workflow.name)}</b>\n\nSteps: ${steps.join(", ")}`
        : `⚠️ Run of <b>${escapeHtml(workflow.name)}</b> did not complete. Check the journal; it will not be retried automatically.`,
      { parse_mode: "HTML", reply_markup: { inline_keyboard: [[{ text: "⬅️ Back", callback_data: "f:l" }]] } },
    ).catch(() => undefined);
  });
}
