// Base44 backend function entry point.
// Telegram calls this URL on every update, so it must answer fast, reject anything
// without the webhook secret, and claim each update durably before doing any work.
import { createClientFromRequest } from "@base44/sdk";
import { createBot } from "../bot";
import { loadConfig, missingConfig } from "../config";
import { createLogger } from "../lib/logger";
import { commandName, timingSafeEqual } from "../lib/telegram";
import { type EntityClient, UpdateClaimStore } from "../lib/updates";
import type { AuditEvent, BotDeps } from "../types";
import { BUILD_INFO } from "../version";

const SERVICE = "universal-telegram-bot";
const log = createLogger("telegramWebhook");
const config = loadConfig();
const missing = missingConfig(config);

let bot: ReturnType<typeof createBot> | null = null;

// Audit trail lives in the TelegramUpdate entity written by the claim store.
// Console lines remain a secondary signal and never contain secrets.
const audit = async (event: AuditEvent): Promise<void> => {
  log.info("audit", { ...event });
};

const deps: BotDeps = { config, audit, log, build: BUILD_INFO };

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

interface UpdateMeta {
  chatId: number | null;
  chatType: string | null;
  actorId: number | null;
  kind: string;
  command: string | null;
}

function readUpdateMeta(update: Record<string, unknown>): UpdateMeta {
  const message = (update.message ??
    update.edited_message ??
    update.channel_post ??
    (update.callback_query as Record<string, unknown> | undefined)?.message) as
    | Record<string, unknown>
    | undefined;
  const chat = message?.chat as Record<string, unknown> | undefined;
  const callback = update.callback_query as Record<string, unknown> | undefined;
  const from = (callback?.from ?? message?.from) as Record<string, unknown> | undefined;
  const text = typeof message?.text === "string" ? message.text : undefined;

  const kind = update.message
    ? "message"
    : update.edited_message
      ? "edited_message"
      : update.channel_post
        ? "channel_post"
        : update.callback_query
          ? "callback_query"
          : update.chat_member
            ? "chat_member"
            : update.my_chat_member
              ? "my_chat_member"
              : "other";

  return {
    chatId: typeof chat?.id === "number" ? chat.id : null,
    chatType: typeof chat?.type === "string" ? chat.type : null,
    actorId: typeof from?.id === "number" ? from.id : null,
    kind,
    command: text ? commandName(text) : null,
  };
}

Deno.serve(async (req) => {
  if (req.method === "GET") {
    return json({
      ok: missing.length === 0,
      service: SERVICE,
      build: BUILD_INFO,
      source_hash: BUILD_INFO.sourceHash,
      runtime: config.runtime,
      owners_configured: config.ownerIds.length,
      dedupe: "durable_entity_cas",
      missing,
    });
  }

  if (req.method !== "POST") {
    return json({ ok: false, error: "method_not_allowed" }, 405);
  }

  if (!config.webhookSecret) {
    log.error("webhook secret is not configured, refusing updates");
    return json({ ok: false, error: "webhook_secret_not_configured" }, 503);
  }

  const provided = req.headers.get("x-telegram-bot-api-secret-token");
  if (!timingSafeEqual(provided, config.webhookSecret)) {
    log.warn("rejected update with a bad secret header");
    return json({ ok: false, error: "unauthorized" }, 401);
  }

  let update: Record<string, unknown>;
  try {
    update = (await req.json()) as Record<string, unknown>;
  } catch {
    return json({ ok: false, error: "invalid_json" }, 400);
  }

  const updateId = typeof update.update_id === "number" ? update.update_id : null;
  if (updateId === null) {
    return json({ ok: false, error: "missing_update_id" }, 400);
  }

  // Durable claim. Never in-memory: the entity is the only source of truth.
  const claimToken = crypto.randomUUID();
  const store = new UpdateClaimStore(
    createClientFromRequest(req).asServiceRole.entities.TelegramUpdate as unknown as EntityClient,
  );
  const meta = readUpdateMeta(update);
  const claim = await store.claim({
    updateId,
    claimToken,
    chatId: meta.chatId,
    chatType: meta.chatType,
    actorId: meta.actorId,
    updateKind: meta.kind,
    command: meta.command,
  });

  if (claim.outcome === "unavailable") {
    // Fail closed: processing without a durable claim would risk a duplicate send.
    log.error("claim store unavailable, refusing update", { update_id: updateId, reason: claim.reason });
    return json({ ok: false, error: "claim_store_unavailable", reason: claim.reason }, 503);
  }

  if (claim.outcome === "duplicate") {
    return json({ ok: true, duplicate: true, update_id: updateId, reason: claim.reason, bulk_used: claim.bulkUsed });
  }

  if (!bot) {
    if (!config.botToken) {
      await store.release(claim.recordId ?? "");
      log.error("bot token is not configured, refusing updates");
      return json({ ok: false, error: "bot_token_not_configured" }, 503);
    }
    bot = createBot(deps);
  }

  if (!bot.isInited()) {
    try {
      await bot.init();
    } catch (error) {
      // Release so the Telegram retry can claim it again.
      await store.release(claim.recordId ?? "");
      log.error("bot init failed, released claim", { error: String(error), update_id: updateId });
      return json({ ok: false, error: "bot_init_failed" }, 503);
    }
  }

  try {
    await bot.handleUpdate(update as never);
    await store.finish(claim.recordId ?? "", "done");
    return json({ ok: true, claimed: true, update_id: updateId, attempts: claim.attempts, bulk_used: claim.bulkUsed });
  } catch (error) {
    // Acknowledged on purpose: a 5xx would make Telegram redeliver a broken update.
    await store.finish(claim.recordId ?? "", "failed", String(error));
    log.error("handleUpdate threw, acknowledging", { error: String(error), update_id: updateId });
    return json({ ok: true, handled: false, update_id: updateId });
  }
});
