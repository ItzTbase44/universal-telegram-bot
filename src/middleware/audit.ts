import type { MiddlewareFn } from "grammy/web";
import { commandName, isCommandText } from "../lib/telegram";
import type { AuditEvent, BotDeps } from "../types";

/** An audit failure must never break message handling. */
export async function safeAudit(deps: BotDeps, event: AuditEvent): Promise<void> {
  try {
    await deps.audit(event);
  } catch (error) {
    deps.log.warn("audit sink failed", { error: String(error), action: event.action });
  }
}

export function buildEvent(
  deps: BotDeps,
  input: {
    actorId: number | null;
    actorUsername: string | null;
    chatId: number | null;
    chatType: string | null;
    action: string;
    outcome: AuditEvent["outcome"];
    detail?: string;
  },
): AuditEvent {
  return { ...input, at: new Date().toISOString() };
}

/** Records every command received, before any handler decides what to do with it. */
export function auditInbound(deps: BotDeps): MiddlewareFn {
  return async (ctx, next) => {
    const text = ctx.message?.text;
    if (isCommandText(text)) {
      await safeAudit(
        deps,
        buildEvent(deps, {
          actorId: ctx.from?.id ?? null,
          actorUsername: ctx.from?.username ?? null,
          chatId: ctx.chat?.id ?? null,
          chatType: ctx.chat?.type ?? null,
          action: `command:${commandName(text) ?? "unknown"}`,
          outcome: "allowed",
        }),
      );
    }
    await next();
  };
}
