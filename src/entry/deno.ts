// Base44 backend function entry point.
// Telegram calls this URL on every update, so it must answer fast and must
// reject anything that does not carry the webhook secret header.
import { createBot } from "../bot";
import { loadConfig, missingConfig } from "../config";
import { createLogger } from "../lib/logger";
import { timingSafeEqual } from "../lib/telegram";
import type { AuditEvent, BotDeps } from "../types";
import { BUILD_INFO } from "../version";

const SERVICE = "universal-telegram-bot";
const log = createLogger("telegramWebhook");
const config = loadConfig();
const missing = missingConfig(config);

let bot: ReturnType<typeof createBot> | null = null;

// Telegram retries an update when it does not receive a 2xx. Track recent update
// ids so a retry is acknowledged without running the handlers a second time.
const DEDUPE_TTL_MS = 10 * 60 * 1000;
const seenUpdates = new Map<number, number>();

function isDuplicateUpdate(updateId: number | undefined): boolean {
  if (updateId === undefined) return false;
  const now = Date.now();
  for (const [id, seenAt] of seenUpdates) {
    if (now - seenAt > DEDUPE_TTL_MS) seenUpdates.delete(id);
  }
  if (seenUpdates.has(updateId)) return true;
  seenUpdates.set(updateId, now);
  return false;
}

// Phase 1 writes the audit trail to structured logs. Persisting it to a Base44
// entity lands with the storage step, behind this same sink signature.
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

Deno.serve(async (req) => {
  if (req.method === "GET") {
    // Health probe. Never reports token or secret values.
    return json({
      ok: missing.length === 0,
      service: SERVICE,
      build: BUILD_INFO,
      runtime: config.runtime,
      owners_configured: config.ownerIds.length,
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

  if (!bot) {
    if (!config.botToken) {
      log.error("bot token is not configured, refusing updates");
      return json({ ok: false, error: "bot_token_not_configured" }, 503);
    }
    bot = createBot(deps);
  }

  // grammY 1.48 does not initialise itself inside handleUpdate, so do it here.
  // A transient getMe failure should let Telegram retry, unlike a handler error.
  if (!bot.isInited()) {
    try {
      await bot.init();
    } catch (error) {
      log.error("bot init failed", { error: String(error) });
      return json({ ok: false, error: "bot_init_failed" }, 503);
    }
  }

  let update: unknown;
  try {
    update = await req.json();
  } catch {
    return json({ ok: false, error: "invalid_json" }, 400);
  }

  const updateId = (update as { update_id?: number }).update_id;
  if (isDuplicateUpdate(updateId)) {
    log.info("duplicate update acknowledged", { update_id: updateId });
    return json({ ok: true, duplicate: true });
  }

  try {
    await bot.handleUpdate(update as never);
  } catch (error) {
    // Acknowledged on purpose: a 5xx response makes Telegram redeliver the same
    // update indefinitely, which turns one bad update into a retry storm.
    log.error("handleUpdate threw, acknowledging to stop redelivery", {
      error: String(error),
      update_id: updateId,
    });
    return json({ ok: true, handled: false });
  }

  return json({ ok: true });
});
