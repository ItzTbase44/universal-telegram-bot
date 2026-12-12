// NEXUS durable scheduler tick — invoked by a Base44 scheduled workflow, never by Telegram traffic.
//
// Called only from a workflow (as an app admin), so it authenticates that way: no user means 401,
// a non-admin means 403. All data access then uses the service role.
//
// Claiming is honest about its guarantee. There is no compare-and-set primitive in the entity API,
// so the claim is: write a unique claim_ref, read it back, and only proceed if our own ref is what
// came back. That narrows the window but does not prove mutual exclusion under true concurrency, so
// only side-effect-free job types execute. Anything with an external effect stays PAUSED.
import { createClientFromRequest } from "npm:@base44/sdk@0.8.63";

const CLAIM_TTL_MS = 2 * 60 * 1000;
const BATCH_LIMIT = 10;
const SUPPORTED_TYPES = new Set(["diagnostic.complete"]);
const DEFERRED_TYPES = new Set([
  "forward.deliver",
  "studio.publish",
  "report.recurring",
  "night_mode.toggle",
  "broadcast.send",
  "captcha.expire",
  "restriction.expire",
]);

function claimRef(): string {
  return `c${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
}

function nowIso(): string {
  return new Date().toISOString();
}

Deno.serve(async (req) => {
  const base44 = createClientFromRequest(req);
  const user = await base44.auth.me().catch(() => null);
  if (!user) return Response.json({ ok: false, error: "unauthorized" }, { status: 401 });
  if (user.role !== "admin") return Response.json({ ok: false, error: "forbidden" }, { status: 403 });

  const db = base44.asServiceRole.entities;
  const startedAt = nowIso();
  const summary = { ok: true, startedAt, disabled: false, due: 0, claimed: 0, completed: 0, paused: 0, skipped: 0, failed: 0, jobs: [] as Array<Record<string, unknown>> };

  if (Deno.env.get("NEXUS_SCHEDULER_DISABLED") === "1") {
    summary.disabled = true;
    return Response.json(summary);
  }

  const now = Date.now();
  let pending: Array<Record<string, unknown>> = [];
  try {
    const page = await db.TelegramScheduledJob.filter({ status: "PENDING" }, { sort: "run_at", limit: BATCH_LIMIT });
    pending = (page?.items ?? []) as Array<Record<string, unknown>>;
  } catch (error) {
    return Response.json({ ok: false, error: `job read failed: ${String(error).slice(0, 120)}`, ...summary }, { status: 500 });
  }

  // A claim older than its TTL is abandoned: the tick that took it never finished.
  let stale: Array<Record<string, unknown>> = [];
  try {
    const claimed = await db.TelegramScheduledJob.filter({ status: "CLAIMED" }, { sort: "run_at", limit: BATCH_LIMIT });
    stale = ((claimed?.items ?? []) as Array<Record<string, unknown>>).filter((row) => {
      const expires = Date.parse(String(row.claim_expires_at ?? ""));
      return !Number.isFinite(expires) || expires < now;
    });
  } catch {
    stale = [];
  }

  const due = [...pending, ...stale].filter((row) => {
    const runAt = Date.parse(String(row.run_at ?? ""));
    return !Number.isFinite(runAt) || runAt <= now;
  }).slice(0, BATCH_LIMIT);
  summary.due = due.length;

  for (const row of due) {
    const id = String(row.id ?? "");
    const jobType = String(row.job_type ?? "");
    const ref = claimRef();
    const claimExpires = new Date(Date.now() + CLAIM_TTL_MS).toISOString();
    const attempts = Number(row.attempts ?? 0) + 1;

    try {
      await db.TelegramScheduledJob.update(id, {
        status: "CLAIMED",
        claim_ref: ref,
        claim_expires_at: claimExpires,
        attempts,
        last_error: "",
      });
    } catch (error) {
      summary.failed += 1;
      summary.jobs.push({ job_id: row.job_id, status: "CLAIM_FAILED", error: String(error).slice(0, 120) });
      continue;
    }

    // Read back: if another tick overwrote the claim, this one must not run the job.
    let verified: Record<string, unknown> | null = null;
    try {
      const page = await db.TelegramScheduledJob.filter({ job_id: row.job_id }, { limit: 1 });
      verified = ((page?.items ?? [])[0] ?? null) as Record<string, unknown> | null;
    } catch {
      verified = null;
    }
    if (!verified || String(verified.claim_ref ?? "") !== ref) {
      summary.skipped += 1;
      summary.jobs.push({ job_id: row.job_id, status: "SKIPPED_NOT_OWNER" });
      continue;
    }
    summary.claimed += 1;

    if (DEFERRED_TYPES.has(jobType)) {
      // No exclusive-claim guarantee, so nothing with an external effect runs automatically.
      await db.TelegramScheduledJob.update(id, {
        status: "PAUSED",
        retry_class: "manual",
        last_error: "this job type needs verified exclusive execution and stays disabled",
      }).catch(() => undefined);
      summary.paused += 1;
      summary.jobs.push({ job_id: row.job_id, status: "PAUSED" });
      continue;
    }
    if (!SUPPORTED_TYPES.has(jobType)) {
      await db.TelegramScheduledJob.update(id, {
        status: "FAILED",
        retry_class: "permanent",
        last_error: `unknown job type ${jobType.slice(0, 40)}`,
      }).catch(() => undefined);
      summary.failed += 1;
      summary.jobs.push({ job_id: row.job_id, status: "FAILED_UNKNOWN_TYPE" });
      continue;
    }

    await db.TelegramScheduledJob.update(id, { status: "RUNNING" }).catch(() => undefined);
    const finishedAt = nowIso();
    const result = {
      jobType,
      claimedBy: ref,
      startedAt,
      finishedAt,
      note: "diagnostic job: no external side effect",
    };
    try {
      await db.TelegramScheduledJob.update(id, {
        status: "COMPLETED",
        result_json: JSON.stringify(result),
        completed_at: finishedAt,
        claim_expires_at: "",
        retry_class: "none",
      });
      summary.completed += 1;
      summary.jobs.push({ job_id: row.job_id, status: "COMPLETED", claim: ref });
    } catch (error) {
      await db.TelegramScheduledJob.update(id, {
        status: "FAILED",
        last_error: `completion write failed: ${String(error).slice(0, 120)}`,
        retry_class: "transient",
      }).catch(() => undefined);
      summary.failed += 1;
      summary.jobs.push({ job_id: row.job_id, status: "FAILED_WRITE" });
    }
  }

  summary.finishedAt = nowIso();
  return Response.json(summary);
});
