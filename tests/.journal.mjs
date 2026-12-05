// src/lib/journal.ts
function sanitize(text, limit = 200) {
  return String(text ?? "").replace(/\b\d{6,}:[A-Za-z0-9_-]{20,}\b/g, "[redacted-token]").replace(/Bearer\s+[A-Za-z0-9._-]{10,}/gi, "Bearer [redacted]").replace(/\b[A-Za-z0-9_-]{32,}\b/g, "[redacted]").slice(0, limit);
}
function argsJson(args) {
  try {
    return sanitize(JSON.stringify(args ?? {}), 500);
  } catch {
    return "{}";
  }
}
function classifyFailure(error) {
  if (error?.definite === true) return "FAILED";
  const message = String(
    error?.description ?? error?.message ?? error ?? ""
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
    "is not a registered user"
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
    "504"
  ];
  if (uncertain.some((needle) => message.includes(needle))) return "UNCERTAIN";
  return "UNCERTAIN";
}
function blocksReplay(state) {
  return state === "COMPLETED" || state === "EXECUTING" || state === "UNCERTAIN" || state === "PENDING";
}
function createJournal(store) {
  return {
    store,
    async run(spec, execute) {
      const prior = await store.byIdempotency(spec.idempotencyKey);
      if (prior && blocksReplay(prior.state)) {
        return {
          ok: false,
          state: "REFUSED",
          error: `this action was already ${prior.state.toLowerCase()}`,
          actionRef: prior.actionRef,
          previous: prior.state
        };
      }
      const now = (/* @__PURE__ */ new Date()).toISOString();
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
        completedAt: ""
      });
      if (!created) {
        return {
          ok: false,
          state: "REFUSED",
          error: "the journal could not record intent, so nothing was executed",
          actionRef: null,
          previous: null
        };
      }
      await store.update(created.id, {
        state: "EXECUTING",
        executingAt: (/* @__PURE__ */ new Date()).toISOString()
      });
      try {
        const value = await execute();
        await store.update(created.id, {
          state: "COMPLETED",
          completedAt: (/* @__PURE__ */ new Date()).toISOString(),
          resultJson: sanitize(JSON.stringify(value ?? {}), 300)
        });
        return { ok: true, state: "COMPLETED", value, actionRef: created.actionRef };
      } catch (error) {
        const state = classifyFailure(error);
        await store.update(created.id, {
          state,
          completedAt: (/* @__PURE__ */ new Date()).toISOString(),
          error: sanitize(String(error?.description ?? error), 200)
        });
        return {
          ok: false,
          state,
          error: sanitize(String(error?.description ?? error), 160),
          actionRef: created.actionRef
        };
      }
    },
    async recover(actionRef, decision, actorId, note) {
      const row = await store.byRef(actionRef);
      if (!row) return { ok: false, state: null, error: "action not found" };
      if (row.state !== "UNCERTAIN" && row.state !== "FAILED") {
        return { ok: false, state: row.state, error: `only uncertain or failed actions can be recovered` };
      }
      const next = decision === "confirmed_completed" ? "COMPLETED" : decision === "confirmed_failed" ? "FAILED" : "CANCELLED";
      const ok = await store.update(row.id, {
        state: next,
        recoveryStatus: `${decision} by ${actorId}: ${sanitize(note, 120)}`
      });
      return { ok, state: next, error: ok ? null : "recovery write failed" };
    }
  };
}
function newActionRef(prefix, now = Date.now(), random = Math.random()) {
  const time = now.toString(36).slice(-6);
  const noise = Math.floor(random * 46656).toString(36).padStart(3, "0");
  return `${prefix}${time}${noise}`.slice(0, 16);
}
var EMPTY_COUNTS = {
  PENDING: 0,
  AUTHORIZED: 0,
  EXECUTING: 0,
  COMPLETED: 0,
  FAILED: 0,
  UNCERTAIN: 0,
  CANCELLED: 0
};
export {
  EMPTY_COUNTS,
  argsJson,
  blocksReplay,
  classifyFailure,
  createJournal,
  newActionRef,
  sanitize
};
