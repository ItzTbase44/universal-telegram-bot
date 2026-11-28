// Isolated concurrency harness for the claim store.
//
// This exists so the fast path can be exercised at 50-way concurrency without
// initialising the bot or sending any Telegram message. It imports the SAME
// src/lib/updates.ts the production webhook uses, so it tests the real logic,
// not a reimplementation. It is never exposed as a Telegram endpoint.
import { createClientFromRequest } from "@base44/sdk";
import { UpdateClaimStore } from "../lib/updates";
import type { EntityClient } from "../lib/updates";

Deno.serve(async (req) => {
  if (req.method !== "POST") {
    return Response.json({ ok: false, error: "method_not_allowed" }, { status: 405 });
  }

  const body = await req.json().catch(() => null) as
    | { update_id?: unknown; finish?: boolean; hold?: boolean }
    | null;

  if (!body || typeof body.update_id !== "number") {
    return Response.json({ ok: false, error: "missing_update_id" }, { status: 400 });
  }

  const base44 = createClientFromRequest(req);
  const store = new UpdateClaimStore(
    base44.asServiceRole.entities.TelegramUpdate as unknown as EntityClient,
  );

  const claim = await store.claim({
    updateId: body.update_id,
    claimToken: crypto.randomUUID(),
    chatId: 8435391488,
    chatType: "private",
    updateKind: "message",
    command: null,
    actorId: 8435391488,
  });

  // "hold" leaves the record processing so lease-expiry behaviour can be tested.
  if (claim.outcome === "claimed" && body.hold !== true) {
    await store.finish(claim.recordId ?? "", "done");
  }

  return Response.json({
    ok: true,
    outcome: claim.outcome,
    reason: claim.reason ?? null,
    attempts: claim.attempts,
    bulk_used: claim.bulkUsed,
    record_id: claim.recordId,
  });
});
