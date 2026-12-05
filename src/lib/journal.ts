// Action execution journal.
//
// The rule this file exists to enforce: intent is written down before a side effect, and a
// result that could not be confirmed is never retried automatically.
//
// What it does NOT do: it cannot make Telegram's API and the database commit together.
// Base44 has no cross-service transaction and no unique constraint, so a duplicate check is
// a read followed by a write. Two workers racing on the same idempotency key can both pass
// the read. The window is small and the check is best effort, so no exactly-once claim is
// made anywhere in this build.

export type ActionState =
  | "PENDING"
  | "AUTHORIZED"
  | "EXECUTING"
  | "COMPLETED"
  | "FAILED"
  | "UNCERTAIN"
  | "CANCELLED";

export type RiskLevel = "low" | "material" | "irreversible";

export interface JournalRow {
  id: string;
  actionRef: string;
  updateId: number | null;
  actorId: number | null;
  chatId: number | null;
  engine: string;
  actionType: string;
  argsJson: string;
  risk: RiskLevel;
  authStatus: string;
  idempotencyKey: string;
  state: ActionState;
  recoveryStatus: string;
  error: string;
  resultJson: string;
  createdAt: string;
  executingAt: string;
  completedAt: string;
}

export interface JournalStore {
  create: (row: Omit<JournalRow, "id">) => Promise<{ id: string; actionRef: string } | null>;
  update: (id: string, patch: Partial<JournalRow>) => Promise<boolean>;
  byRef: (actionRef: string) => Promise<JournalRow | null>;
  byIdempotency: (key: string) => Promise<JournalRow | null>;
  recent: (limit: number) => Promise<JournalRow[]>;
  byState: (state: ActionState, limit: number) => Promise<JournalRow[]>;
  counts: () => Promise<Record<ActionState, number>>;
}

export interface ActionSpec {
  actionRef: string;
  updateId: number | null;
  actorId: number | null;
  chatId: number | null;
  engine: string;
  actionType: string;
  args: Record<string, unknown>;
  risk: RiskLevel;
  authStatus: string;
  /** Same key for the same intended action, so a redelivery is refused rather than repeated. */
  idempotencyKey: string;
}

export type JournalOutcome<T> =
  | { ok: true; state: "COMPLETED"; value: T; actionRef: string }
  | { ok: false; state: "FAILED" | "UNCERTAIN" | "CANCELLED"; error: string; actionRef: string }
  | { ok: false; state: "REFUSED"; error: string; actionRef: string | null; previous: ActionState | null };

/** Secrets and identities never reach the journal. */
export function sanitize(text: string, limit = 200): string {
  return String(text ?? "")
    .replace(/\b\d{6,}:[A-Za-z0-9_-]{20,}\b/g, "[redacted-token]")
    .replace(/Bearer\s+[A-Za-z0-9._-]{10,}/gi, "Bearer [redacted]")
    .replace(/\b[A-Za-z0-9_-]{32,}\b/g, "[redacted]")
    .slice(0, limit);
}

export function argsJson(args: Record<string, unknown>): string {
  try {
    return sanitize(JSON.stringify(args ?? {}), 500);
  } catch {
    return "{}";
  }
}

/**
 * A definitive refusal (Telegram said no) is FAILED. Anything that could have reached
 * Telegram but produced no readable answer is UNCERTAIN, because the action may have
 * happened. Getting this backwards is how bots double-post.
 */
export function classifyFailure(error: unknown): "FAILED" | "UNCERTAIN" {
  // A caller that knows the operation was refused before any external call sets this flag,
  // so a business validation failure is never recorded as an unknown external outcome.
  if ((error as { definite?: boolean } | null)?.definite === true) return "FAILED";
  const message = String(
    (error as { description?: string; message?: string })?.description ??
      (error as { message?: string })?.message ??
      error ??
      "",
  ).toLowerCase();
  if (!message) return "UNCERTAIN";
  const definite = [
    "bad request",
    "not enough rights",
    "chat not found",
    "user not found",
    "message to edit not found",
    "message can't be deleted",
    "forbidden",
    "bot was blocked",
    "have no rights",
    "not a member",
    "topic_closed",
    "topic closed",
    "chat_write_forbidden",
    "message is too long",
    "too many requests",
    "never started the bot",
    "is not a registered user",
  ];
  if (definite.some((needle) => message.includes(needle))) return "FAILED";
  const uncertain = [
    "timeout",
    "timed out",
    "aborted",
    "etimedout",
    "econnreset",
    "socket",
    "network",
    "fetch failed",
    "internal server error",
    "bad gateway",
    "gateway timeout",
    "service unavailable",
    "502",
    "503",
    "504",
  ];
  if (uncertain.some((needle) => message.includes(needle))) return "UNCERTAIN";
  return "UNCERTAIN";
}

/** States that must never be executed again without a person looking at them. */
export function blocksReplay(state: ActionState): boolean {
  return state === "COMPLETED" || state === "EXECUTING" || state === "UNCERTAIN" || state === "PENDING";
}

export interface ActionJournal {
  store: JournalStore;
  run: <T>(spec: ActionSpec, execute: () => Promise<T>) => Promise<JournalOutcome<T>>;
  /** Records a decision about an uncertain or failed action. Never re-executes anything. */
  recover: (
    actionRef: string,
    decision: "confirmed_completed" | "confirmed_failed" | "cancelled",
    actorId: number,
    note: string,
  ) => Promise<{ ok: boolean; state: ActionState | null; error: string | null }>;
}

export function createJournal(store: JournalStore): ActionJournal {
  return {
    store,
    async run<T>(spec: ActionSpec, execute: () => Promise<T>): Promise<JournalOutcome<T>> {
      // 1. A previous attempt at the same intent blocks a second side effect.
      const prior = await store.byIdempotency(spec.idempotencyKey);
      if (prior && blocksReplay(prior.state)) {
        return {
          ok: false,
          state: "REFUSED",
          error: `this action was already ${prior.state.toLowerCase()}`,
          actionRef: prior.actionRef,
          previous: prior.state,
        };
      }

      // 2. Intent is durable before the side effect. If this write fails, nothing runs.
      const now = new Date().toISOString();
      const created = await store.create({
        actionRef: spec.actionRef,
        updateId: spec.updateId,
        actorId: spec.actorId,
        chatId: spec.chatId,
        engine: spec.engine,
        actionType: spec.actionType,
        argsJson: argsJson(spec.args),
        risk: spec.risk,
        authStatus: spec.authStatus,
        idempotencyKey: spec.idempotencyKey,
        state: "PENDING",
        recoveryStatus: "",
        error: "",
        resultJson: "",
        createdAt: now,
        executingAt: "",
        completedAt: "",
      });
      if (!created) {
        return {
          ok: false,
          state: "REFUSED",
          error: "the journal could not record intent, so nothing was executed",
          actionRef: null,
          previous: null,
        };
      }

      // 3. Executing is recorded before the call, so a crash leaves a visible trace.
      await store.update(created.id, {
        state: "EXECUTING",
        executingAt: new Date().toISOString(),
      });

      try {
        const value = await execute();
        await store.update(created.id, {
          state: "COMPLETED",
          completedAt: new Date().toISOString(),
          resultJson: sanitize(JSON.stringify(value ?? {}), 300),
        });
        return { ok: true, state: "COMPLETED", value, actionRef: created.actionRef };
      } catch (error) {
        const state = classifyFailure(error);
        await store.update(created.id, {
          state,
          completedAt: new Date().toISOString(),
          error: sanitize(String((error as { description?: string })?.description ?? error), 200),
        });
        return {
          ok: false,
          state,
          error: sanitize(String((error as { description?: string })?.description ?? error), 160),
          actionRef: created.actionRef,
        };
      }
    },

    async recover(actionRef, decision, actorId, note) {
      const row = await store.byRef(actionRef);
      if (!row) return { ok: false, state: null, error: "action not found" };
      if (row.state !== "UNCERTAIN" && row.state !== "FAILED") {
        return { ok: false, state: row.state, error: `only uncertain or failed actions can be recovered` };
      }
      const next: ActionState = decision === "confirmed_completed"
        ? "COMPLETED"
        : decision === "confirmed_failed"
          ? "FAILED"
          : "CANCELLED";
      const ok = await store.update(row.id, {
        state: next,
        recoveryStatus: `${decision} by ${actorId}: ${sanitize(note, 120)}`,
      });
      return { ok, state: next, error: ok ? null : "recovery write failed" };
    },
  };
}

/** Stable, short reference used in callback data and shown to owners. */
export function newActionRef(prefix: string, now = Date.now(), random = Math.random()): string {
  const time = now.toString(36).slice(-6);
  const noise = Math.floor(random * 46656).toString(36).padStart(3, "0");
  return `${prefix}${time}${noise}`.slice(0, 16);
}

export const EMPTY_COUNTS: Record<ActionState, number> = {
  PENDING: 0,
  AUTHORIZED: 0,
  EXECUTING: 0,
  COMPLETED: 0,
  FAILED: 0,
  UNCERTAIN: 0,
  CANCELLED: 0,
};
