// /flow — event-driven automation inside a community.
//
// Creation is a guided wizard and always produces a DISABLED workflow. Enabling is a separate,
// confirmed action. Every execution is journalled and recorded, and an unreadable dedupe store
// fails closed rather than risking a duplicate side effect.
import type { Composer, Context } from "grammy/web";
import type { BotDeps } from "../types";
import { denyIfNotGroupStaff, escapeHtml } from "../ui/guard";
import { digest } from "../lib/insight";
import { newActionRef } from "../lib/journal";
import {
  FlowRepository, decide, isActionKind, isFlowTrigger, type FlowAction, type FlowActionKind, type FlowConditions,
  type FlowTrigger, type FlowWorkflow,
} from "../lib/flow";

// The wizard draft is a durable row, not conversation state: the state field is length-limited
// (a JSON draft was truncated in production) and each webhook invocation may run in a fresh
// isolate, so an in-memory or over-long draft would silently vanish between steps.
interface Draft {
  id: string;
  step: "name" | "keyword" | "saved";
  name: string;
  trigger: FlowTrigger;
  action: FlowActionKind;
  keywords: string[];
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
  const action = isActionKind(row.action) ? row.action : "notify_owners";
  const keywords = String(row.keywords ?? "").split(",").map((word) => word.trim()).filter(Boolean).slice(0, 5);
  return { id: String(row.id ?? ""), step, name: String(row.name ?? "").slice(0, 60), trigger, action, keywords };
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

async function saveDraft(deps: BotDeps, userId: number, chatId: number, draft: Omit<Draft, "id">): Promise<boolean> {
  if (!deps.flowDrafts) return false;
  const payload = {
    user_id: userId,
    chat_id: chatId,
    step: draft.step,
    name: draft.name.slice(0, 60),
    trigger: draft.trigger,
    action: draft.action,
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
  await saveDraft(deps, userId, chatId, { step: "saved", name: "", trigger: "message", action: "notify_owners", keywords: [] });
}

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
};

export function registerFlowCommands(bot: Composer<Context>, deps: BotDeps): void {
  const repo = (): FlowRepository | null =>
    deps.flow ? new FlowRepository(deps.flow, deps.flowRuns) : null;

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

  bot.command("flow", async (ctx) => {
    if (!isGroup(ctx)) {
      await ctx.reply("🔀 FLOW manages one community's automations. Open /flow inside the group.").catch(() => undefined);
      return;
    }
    if (await denyIfNotGroupStaff(deps, ctx, "flow")) return;
    const chatId = ctx.chat!.id;
    const store = repo();
    const workflows = store ? await store.list(chatId, 6) : [];
    const lines = ["🔀 <b>NEXUS FLOW</b>", "", "<i>Event-driven automations for this community. Nothing fires until you enable it.</i>", ""];
    if (workflows.length === 0) lines.push("<i>No workflows yet.</i>");
    const rows = workflows.map((workflow) => [
      { text: `${workflow.state === "ACTIVE" ? "🟢" : workflow.state === "PAUSED" ? "🟠" : "⚫"} ${workflow.name.slice(0, 24)}`, callback_data: `f:v:${workflow.id}` },
    ]);
    await ctx.reply(lines.join("\n"), {
      parse_mode: "HTML",
      reply_markup: {
        inline_keyboard: [
          ...rows,
          [{ text: "➕ New workflow", callback_data: "f:n" }, { text: "🔄 Refresh", callback_data: "f:l" }],
          [{ text: "🛑 Emergency stop", callback_data: "f:x" }],
        ],
      },
    }).catch(() => undefined);
  });

  bot.callbackQuery("f:l", async (ctx) => {
    if (await denyIfNotGroupStaff(deps, ctx, "flow")) return;
    const chatId = ctx.chat?.id;
    if (!chatId) return;
    const store = repo();
    const workflows = store ? await store.list(chatId, 6) : [];
    await ctx.answerCallbackQuery().catch(() => undefined);
    const lines = ["🔀 <b>NEXUS FLOW</b>", ""];
    if (workflows.length === 0) lines.push("<i>No workflows yet.</i>");
    for (const workflow of workflows) lines.push(summary(workflow), "");
    await ctx.editMessageText(lines.join("\n"), {
      parse_mode: "HTML",
      reply_markup: {
        inline_keyboard: [
          ...workflows.map((workflow) => [{ text: `⚙️ ${workflow.name.slice(0, 26)}`, callback_data: `f:v:${workflow.id}` }]),
          [{ text: "➕ New workflow", callback_data: "f:n" }],
        ],
      },
    }).catch(() => undefined);
  });

  bot.callbackQuery("f:n", async (ctx) => {
    if (await denyIfNotGroupStaff(deps, ctx, "flow")) return;
    await ctx.answerCallbackQuery().catch(() => undefined);
    await saveDraft(deps, ctx.from.id, ctx.chat?.id ?? 0, { step: "name", name: "", trigger: "message", action: "notify_owners", keywords: [] });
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
          inline_keyboard: [
            ...(Object.keys(TRIGGER_LABEL) as FlowTrigger[]).map((trigger) => [{ text: TRIGGER_LABEL[trigger], callback_data: `f:t:${trigger}` }]),
          ],
        },
      }).catch(() => undefined);
      return;
    }
    if (draft && draft.step === "keyword") {
      const keywords = text.split(",").map((word) => word.trim()).filter(Boolean).slice(0, 5);
      await saveDraft(deps, userId, ctx.chat?.id ?? 0, { ...draft, step: "name", keywords });
      await ctx.reply(`🔀 Keyword filter saved: <i>${escapeHtml(keywords.join(", "))}</i>\n\nPick the action.`, {
        parse_mode: "HTML",
        reply_markup: {
          inline_keyboard: (Object.keys(ACTION_LABEL) as FlowActionKind[]).map((action) => [{ text: ACTION_LABEL[action], callback_data: `f:a:${action}` }]),
        },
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
    await ctx.editMessageText(
      `🔀 Trigger: ${TRIGGER_LABEL[trigger]}\n\nStep 3 — pick the action.`,
      {
        parse_mode: "HTML",
        reply_markup: {
          inline_keyboard: [
            ...(Object.keys(ACTION_LABEL) as FlowActionKind[]).map((action) => [{ text: ACTION_LABEL[action], callback_data: `f:a:${action}` }]),
            [{ text: "🏷 Add a keyword filter", callback_data: "f:k" }],
          ],
        },
      },
    ).catch(() => undefined);
  });

  bot.callbackQuery("f:k", async (ctx) => {
    if (await denyIfNotGroupStaff(deps, ctx, "flow")) return;
    await ctx.answerCallbackQuery().catch(() => undefined);
    const current = await loadDraft(deps, ctx.from.id);
    if (!current) return ctx.answerCallbackQuery({ text: "Draft expired, use /flow", show_alert: true }).catch(() => undefined);
    await saveDraft(deps, ctx.from.id, ctx.chat?.id ?? 0, { ...current, step: "keyword" });
    await ctx.editMessageText("🏷 Send keywords separated by commas. A message fires the workflow when it contains any of them.\n\n<i>/cancel to stop.</i>", { parse_mode: "HTML" }).catch(() => undefined);
  });

  bot.callbackQuery(/^f:a:(notify_owners|send_chat_message|insight_digest)$/, async (ctx) => {
    if (await denyIfNotGroupStaff(deps, ctx, "flow")) return;
    const draft = await loadDraft(deps, ctx.from.id);
    if (!draft || draft.name === "") return ctx.answerCallbackQuery({ text: "Draft expired, use /flow", show_alert: true }).catch(() => undefined);
    const action = ctx.match[1]!;
    if (!isActionKind(action)) return ctx.answerCallbackQuery({ text: "Unknown action" }).catch(() => undefined);
    await saveDraft(deps, ctx.from.id, ctx.chat?.id ?? 0, { ...draft, action });
    await ctx.answerCallbackQuery().catch(() => undefined);
    const conditions: FlowConditions = draft.keywords.length > 0 ? { keywords: draft.keywords } : {};
    await ctx.editMessageText(
      [
        "🔀 <b>PREVIEW</b>",
        "",
        `Name: <b>${escapeHtml(draft.name)}</b>`,
        `Trigger: ${TRIGGER_LABEL[draft.trigger]}`,
        `Conditions: ${draft.keywords.length ? `keywords ${escapeHtml(draft.keywords.join(", "))}` : "none"}`,
        `Action: ${ACTION_LABEL[action]}`,
        "",
        `<i>Saved disabled. Nothing runs until you enable it.</i>`,
        `<i>Conditions: ${escapeHtml(JSON.stringify(conditions))}</i>`,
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
    const actions: FlowAction[] = [{ kind: draft.action, text: draft.name }];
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
          [{ text: "▶️ Run now", callback_data: `f:r:${workflow.id}` }],
          [{ text: "🗑 Delete", callback_data: `f:del:${workflow.id}` }],
          [{ text: "⬅️ Back", callback_data: "f:l" }],
        ],
      },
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

  // Manual run of one workflow, journalled like any other consequential action.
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
          } else {
            const line = await digest(deps.analytics, chatId);
            await ctx.api.sendMessage(chatId, line, { parse_mode: "HTML" }).catch(() => undefined);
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

  void decide;
}
