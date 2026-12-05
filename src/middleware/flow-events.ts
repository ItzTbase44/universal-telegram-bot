// Event bridge: normalized Telegram updates become NEXUS FLOW triggers.
//
// Runs after the handlers so a slow workflow never delays a command. A workflow that is not
// ACTIVE does nothing; the decision itself is pure and tested. Every execution goes through the
// Action Journal and is recorded as a run row, and an unreadable dedupe store fails closed.
import type { MiddlewareFn } from "grammy/web";
import type { BotDeps } from "../types";
import { normalizeUpdate } from "../lib/events";
import { FlowRepository, decide, type FlowEvent, type FlowTrigger } from "../lib/flow";
import { digest } from "../lib/insight";
import { newActionRef } from "../lib/journal";

const TRIGGER_MAP: Record<string, FlowTrigger> = {
  message: "message",
  "member.joined": "member_joined",
  join_request: "join_request",
  channel_post: "channel_post",
  "security.incident": "security_incident",
  "config.change": "config_change",
};

/** Synthetic fixture chats (see src/lib/fixtures.ts) must never fire a real workflow action. */
function isSyntheticChat(chatId: number | null): boolean {
  return chatId !== null && chatId <= -1009999999000 && chatId >= -1009999999999;
}

/**
 * Authorization is re-checked at execution time, not at creation time. A workflow created by an
 * administrator must stop firing the moment that person loses their rights; owners bypass the check.
 */
async function creatorStillAuthorized(deps: BotDeps, ctx: Parameters<MiddlewareFn>[0], workflow: { createdBy: number; chatId: number }): Promise<boolean> {
  if (workflow.createdBy === 0) return true;
  if (deps.config.ownerIds.includes(workflow.createdBy)) return true;
  try {
    const member = await ctx.api.getChatMember(workflow.chatId, workflow.createdBy);
    return member.status === "administrator" || member.status === "creator";
  } catch {
    // An unverifiable permission must not authorize an automated action.
    return false;
  }
}

export function flowEvents(deps: BotDeps): MiddlewareFn {
  return async (ctx, next) => {
    await next();
    if (!deps.flow) return;
    try {
      const event = normalizeUpdate(ctx.update as unknown as Record<string, unknown>);
      const trigger = TRIGGER_MAP[event.type];
      if (!trigger) return;
      if (isSyntheticChat(event.chatId)) return;
      const chatId = event.chatId;
      if (chatId === null) return;
      const store = new FlowRepository(deps.flow, deps.flowRuns);
      const workflows = await store.active(chatId);
      if (workflows.length === 0) return;
      const message = (ctx.update as unknown as { message?: { text?: string; caption?: string } }).message;
      const text = message?.text ?? message?.caption;
      const flowEvent: FlowEvent = {
        id: `${event.type}:${event.updateId ?? "0"}`,
        chatId,
        trigger,
        text,
        messageType: text ? "text" : "media",
        membership: trigger === "member_joined" ? "joined" : undefined,
        depth: 0,
        actorId: event.actorId ?? 0,
      };
      for (const workflow of workflows) {
        const decision = decide(workflow, flowEvent);
        if (!decision.fire) continue;
        if (!(await creatorStillAuthorized(deps, ctx, workflow))) {
          await store.setState(workflow.id, "PAUSED", 0);
          await store.recordRun({
            workflowId: workflow.id, chatId, trigger: workflow.trigger, eventId: flowEvent.id,
            state: "SKIPPED", steps: [], error: "creator lost staff rights; workflow paused",
          });
          continue;
        }
        if (await store.alreadyRan(workflow.id, flowEvent.id)) continue;
        const steps: string[] = [];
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
            idempotencyKey: `flow:${workflow.id}:${flowEvent.id}`,
          },
          async () => {
            for (const action of workflow.actions) {
              steps.push(action.kind);
              if (action.kind === "notify_owners") {
                for (const ownerId of deps.config.ownerIds.slice(0, 2)) {
                  await ctx.api.sendMessage(ownerId, `🔀 <b>${workflow.name}</b> fired in <code>${chatId}</code>`, { parse_mode: "HTML" }).catch(() => undefined);
                }
              } else if (action.kind === "send_chat_message") {
                await ctx.api.sendMessage(chatId, action.text || workflow.name).catch(() => undefined);
              } else if (action.kind === "insight_digest") {
                const line = await digest(deps.analytics, chatId);
                await ctx.api.sendMessage(chatId, line, { parse_mode: "HTML" }).catch(() => undefined);
              } else if (action.kind === "studio_announce") {
                // Cross-engine: a Studio draft is created, never published automatically.
                await deps.studio.create({
                  actor_id: workflow.createdBy || deps.config.ownerIds[0],
                  body: `${action.text || workflow.name}\n\n${flowEvent.text ?? ""}`.slice(0, 900),
                  dest_chat_id: chatId,
                  media_kind: "text",
                  status: "DRAFT",
                  title: workflow.name.slice(0, 60),
                });
              } else if (action.kind === "support_ticket") {
                // Cross-engine: a real ticket is opened for the member who triggered the workflow.
                await deps.support.create({
                  user_id: flowEvent.actorId ?? 0,
                  subject: (flowEvent.text ?? workflow.name).slice(0, 60),
                  thread: JSON.stringify([{ at: new Date().toISOString(), actorId: flowEvent.actorId ?? 0, body: (flowEvent.text ?? "").slice(0, 400), internal: false }]),
                  status: "OPEN",
                  priority: "NORMAL",
                });
              }
            }
            return true;
          },
        );
        if (!outcome.ok) error = "journal or action failed";
        await store.recordRun({
          workflowId: workflow.id,
          chatId,
          trigger: workflow.trigger,
          eventId: flowEvent.id,
          state: outcome.ok ? "COMPLETED" : outcome.state === "UNCERTAIN" ? "UNCERTAIN" : "FAILED",
          steps,
          error,
        });
        if (outcome.ok) await store.markRun(workflow.id, workflow.runCount + 1);
      }
    } catch (error) {
      deps.log.warn("flow bridge failed", { error: error instanceof Error ? error.message : "unknown" });
    }
  };
}
