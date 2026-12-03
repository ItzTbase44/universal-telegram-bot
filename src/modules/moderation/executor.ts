// Moderation execution: verify, decide, act, record.
//
// Order is deliberate. Permissions and the target's status are re-read from Telegram on
// every call, never cached, because a cached verdict could silence an administrator.
// The idempotency key is checked before any Telegram call, so a retried update cannot
// moderate the same person twice.
//
// A dry run never calls Telegram and is never recorded as delivered.

import type { Logger } from "../../lib/logger";
import type { GroupRepository } from "../../lib/groups";
import type { RestrictionRepository } from "../../lib/restrictions";
import type { ModerationLogRepository } from "../../lib/moderation-log";
import { expiryFrom, untilSeconds } from "./duration";
import { idempotencyKey, planAction, type ModerationAction } from "./plan";
import { classifyFailure, newActionRef, type ActionJournal } from "../../lib/journal";

export interface MemberInfo {
  status: string;
  isBot?: boolean;
  canRestrict?: boolean;
  canDelete?: boolean;
}

/**
 * The narrow Telegram surface moderation needs. Injected so tests can supply a fake
 * and assert exactly which calls would have happened.
 */
export interface ModerationApi {
  getChatMember(chatId: number, userId: number): Promise<MemberInfo>;
  banChatMember(chatId: number, userId: number, untilSeconds: number): Promise<unknown>;
  unbanChatMember(chatId: number, userId: number): Promise<unknown>;
  restrictChatMember(chatId: number, userId: number, untilSeconds: number): Promise<unknown>;
  deleteMessage(chatId: number, messageId: number): Promise<unknown>;
}

export interface ModerationDeps {
  /** Optional so existing tests keep working; production always supplies it. */
  journal?: ActionJournal;
  groups: GroupRepository;
  restrictions: RestrictionRepository;
  moderationLog: ModerationLogRepository;
  ownerIds: number[];
  log: Logger;
}

export interface ModerationIntent {
  chatId: number;
  botId: number;
  actorId: number;
  targetId: number;
  action: ModerationAction;
  durationMinutes: number;
  reason: string;
  updateId: number;
  messageId: number | null;
  force: boolean;
}

export type ModerationOutcome = "allowed" | "dry" | "denied" | "error" | "duplicate";

export interface ModerationResult {
  outcome: ModerationOutcome;
  reason: string;
  telegramOk: boolean;
}

function isStaffStatus(status: string): boolean {
  return status === "administrator" || status === "creator";
}

/**
 * Keys currently being executed in this isolate. The durable claim layer already
 * guarantees one execution per update_id across isolates; this closes the remaining
 * same-isolate window between the idempotency read and the Telegram call.
 */
const inFlight = new Set<string>();

export async function executeModeration(
  api: ModerationApi,
  deps: ModerationDeps,
  intent: ModerationIntent,
): Promise<ModerationResult> {
  const key = idempotencyKey(intent.chatId, intent.targetId, intent.action, intent.updateId);

  if (inFlight.has(key)) {
    return { outcome: "duplicate", reason: "this action is already running for this update", telegramOk: false };
  }
  inFlight.add(key);
  try {
    return await runGuarded(api, deps, intent, key);
  } finally {
    inFlight.delete(key);
  }
}

async function runGuarded(
  api: ModerationApi,
  deps: ModerationDeps,
  intent: ModerationIntent,
  key: string,
): Promise<ModerationResult> {
  const already = await deps.moderationLog.alreadyDone(key);
  if (already) {
    return { outcome: "duplicate", reason: "this action was already executed for this update", telegramOk: false };
  }

  // Fresh read of configuration for the action path. Never the display cache.
  const group = await deps.groups.getGroupForAction(intent.chatId);

  let botInfo: MemberInfo;
  let actorInfo: MemberInfo;
  let targetInfo: MemberInfo;
  try {
    [botInfo, actorInfo, targetInfo] = await Promise.all([
      api.getChatMember(intent.chatId, intent.botId),
      api.getChatMember(intent.chatId, intent.actorId),
      api.getChatMember(intent.chatId, intent.targetId),
    ]);
  } catch (error) {
    const reason = `could not verify members with Telegram: ${String(error).slice(0, 100)}`;
    await record(deps, intent, key, "denied", reason, 0, false, "");
    return { outcome: "denied", reason, telegramOk: false };
  }

  const plan = planAction(
    intent.action,
    { id: intent.actorId, isOwner: deps.ownerIds.includes(intent.actorId), isGroupAdmin: isStaffStatus(actorInfo.status) },
    {
      id: intent.targetId,
      isBot: targetInfo.isBot === true || intent.targetId === intent.botId,
      isOwner: deps.ownerIds.includes(intent.targetId),
      isGroupAdmin: isStaffStatus(targetInfo.status),
    },
    {
      groupRegistered: group !== null,
      moderationMode: group?.moderationMode ?? "off",
      optIn: group?.enforcementEnabled === true,
      botCanRestrict: botInfo.canRestrict === true,
      botCanDelete: botInfo.canDelete === true,
      force: intent.force,
    },
  );

  if (plan.decision === "deny") {
    await record(deps, intent, key, "denied", plan.reason, 0, false, "");
    return { outcome: "denied", reason: plan.reason, telegramOk: false };
  }

  if (plan.decision === "dry") {
    await record(deps, intent, key, "dry", plan.reason, intent.durationMinutes, false, "");
    return { outcome: "dry", reason: plan.reason, telegramOk: false };
  }

  const until = untilSeconds(intent.durationMinutes);

  // The Telegram call runs inside the journal, so a timeout is recorded as UNCERTAIN and is
  // never retried automatically. A confirmed rejection stays FAILED.
  const execute = async (): Promise<{ ok: true }> => {
    switch (intent.action) {
      case "delete":
        if (intent.messageId === null) {
          throw new Error("no message to delete");
        }
        await api.deleteMessage(intent.chatId, intent.messageId);
        break;
      case "mute":
        await api.restrictChatMember(intent.chatId, intent.targetId, until);
        break;
      case "unmute":
        await api.restrictChatMember(intent.chatId, intent.targetId, 0);
        break;
      case "ban":
        await api.banChatMember(intent.chatId, intent.targetId, until);
        break;
      case "kick":
        await api.banChatMember(intent.chatId, intent.targetId, 0);
        await api.unbanChatMember(intent.chatId, intent.targetId);
        break;
      case "unban":
        await api.unbanChatMember(intent.chatId, intent.targetId);
        break;
      default:
        throw new Error(`unsupported action ${String(intent.action)}`);
    }
    return { ok: true };
  };

  const journalled = deps.journal
    ? await deps.journal.run(
        {
          actionRef: newActionRef("m"),
          updateId: intent.updateId,
          actorId: intent.actorId,
          chatId: intent.chatId,
          engine: "moderation",
          actionType: `member.${String(intent.action)}`,
          args: { target: intent.targetId, minutes: intent.durationMinutes, message: intent.messageId },
          risk: intent.action === "delete" ? "irreversible" : "material",
          authStatus: "telegram_administrator",
          idempotencyKey: `moderation:${key}`,
        },
        execute,
      )
    : await execute().then(
        (value) => ({ ok: true as const, state: "COMPLETED" as const, value, actionRef: "" }),
        (error: unknown) => ({
          ok: false as const,
          state: classifyFailure(error),
          error: String((error as { description?: string })?.description ?? error),
          actionRef: "",
        }),
      );

  if (!journalled.ok) {
    const message = String(journalled.error).slice(0, 160);
    const uncertain = journalled.state === "UNCERTAIN" || journalled.state === "REFUSED";
    await record(
      deps,
      intent,
      key,
      "error",
      uncertain ? `outcome unknown, not retried: ${message}` : `telegram rejected the action: ${message}`,
      intent.durationMinutes,
      false,
      message,
    );
    return {
      outcome: "error",
      reason: uncertain ? `outcome unknown, not retried: ${message}` : message,
      telegramOk: false,
    };
  }

  const eventId = await record(
    deps, intent, key, "allowed", intent.reason, intent.durationMinutes, true, "",
  );

  if (intent.action === "mute" || intent.action === "ban") {
    await deps.restrictions.create({
      chatId: intent.chatId,
      userId: intent.targetId,
      kind: intent.action,
      reason: intent.reason,
      actorId: intent.actorId,
      expiresAt: expiryFrom(intent.durationMinutes),
      eventId: eventId ?? "",
    });
  }
  if (intent.action === "unmute" || intent.action === "unban") {
    const current = await deps.restrictions.active(intent.chatId, intent.targetId);
    if (current) await deps.restrictions.close(current.id, "lifted", intent.actorId);
  }

  return { outcome: "allowed", reason: intent.reason, telegramOk: true };
}

async function record(
  deps: ModerationDeps,
  intent: ModerationIntent,
  key: string,
  outcome: "allowed" | "dry" | "denied" | "error",
  reason: string,
  durationMinutes: number,
  telegramOk: boolean,
  telegramError: string,
): Promise<string | null> {
  const id = await deps.moderationLog.record({
    chatId: intent.chatId,
    actorId: intent.actorId,
    targetId: intent.targetId,
    action: intent.action,
    outcome,
    reason,
    durationMinutes,
    expiresAt: expiryFrom(durationMinutes),
    updateId: intent.updateId,
    idempotencyKey: key,
    telegramOk,
    telegramError,
    at: new Date().toISOString(),
  });
  deps.log.info("moderation", {
    chat_id: intent.chatId,
    target_id: intent.targetId,
    action: intent.action,
    outcome,
  });
  return id;
}

/**
 * Expiry recovery: lift restrictions whose time has run out.
 * Returns what was lifted, so a caller can report real numbers rather than a guess.
 */
export async function sweepExpired(
  api: ModerationApi,
  deps: ModerationDeps,
  now = Date.now(),
): Promise<{ lifted: number; failed: number }> {
  const nowIso = new Date(now).toISOString();
  const due = await deps.restrictions.dueForExpiry(nowIso);
  let lifted = 0;
  let failed = 0;
  for (const restriction of due) {
    try {
      if (restriction.kind === "mute") {
        await api.restrictChatMember(restriction.chatId, restriction.userId, 0);
      } else {
        await api.unbanChatMember(restriction.chatId, restriction.userId);
      }
      const closed = await deps.restrictions.close(restriction.id, "expired", null);
      if (closed) lifted += 1;
      else failed += 1;
    } catch {
      failed += 1;
    }
  }
  return { lifted, failed };
}
