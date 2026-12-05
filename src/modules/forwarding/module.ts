// Multi-route auto forward.
//
// Runs on ordinary group messages, which the webhook already delivers. Channel sources
// would need channel_post, which is absent from allowed_updates, so a channel-sourced
// route can never fire in production and is reported as blocked rather than working.
//
// Routes are cached per source chat for 60 seconds, including an empty result, so a
// message in a chat with no routes costs zero database reads.

import type { Composer, Context } from "grammy/web";
import type { BotDeps } from "../../types";
import type { ForwardRoute } from "../../lib/forward-routes";
import { newActionRef } from "../../lib/journal";
import { classifyFailure, dedupeKey, shouldRetry } from "./plan";
import { evaluate as evaluateBasic, mediaTypeOf } from "./filters";
import { evaluateRule, type RuleView } from "../../lib/relay-rules";

const ROUTE_TTL_MS = 60_000;
const DEST_WINDOW_MS = 60_000;
const DEST_MAX_PER_WINDOW = 20;

const routeCache = new Map<number, { routes: ForwardRoute[]; at: number }>();
const destWindows = new Map<number, number[]>();

export function invalidateRouteCache(chatId?: number): void {
  if (chatId === undefined) routeCache.clear();
  else routeCache.delete(chatId);
}

async function routesFor(chatId: number, deps: BotDeps): Promise<ForwardRoute[]> {
  const hit = routeCache.get(chatId);
  const now = Date.now();
  if (hit && now - hit.at < ROUTE_TTL_MS) return hit.routes;
  const routes = await deps.forwardRoutes.forSource(chatId);
  routeCache.set(chatId, { routes, at: now });
  return routes;
}

/** Simple per-destination budget so one busy source cannot flood a destination. */
function destinationAllows(chatId: number, now = Date.now()): boolean {
  const stamps = (destWindows.get(chatId) ?? []).filter((at) => now - at < DEST_WINDOW_MS);
  if (stamps.length >= DEST_MAX_PER_WINDOW) {
    destWindows.set(chatId, stamps);
    return false;
  }
  stamps.push(now);
  destWindows.set(chatId, stamps);
  return true;
}

interface MessageLike {
  message_id: number;
  from?: { id?: number };
  text?: string;
  caption?: string;
  photo?: unknown;
  video?: unknown;
  document?: unknown;
  audio?: unknown;
  voice?: unknown;
  animation?: unknown;
}

async function deliver(
  ctx: Context,
  deps: BotDeps,
  route: ForwardRoute,
  message: MessageLike,
  caption: string | null,
): Promise<void> {
  const sourceChatId = ctx.chat!.id;
  const key = dedupeKey(route.routeId, sourceChatId, message.message_id);

  if (await deps.forwardEvents.alreadyHandled(key)) return;

  if (!destinationAllows(route.destChatId)) {
    await deps.forwardEvents.record({
      routeId: route.routeId, dedupeKey: key, sourceChatId,
      sourceMessageId: message.message_id, destChatId: route.destChatId,
      status: "failed", attempts: 0, telegramMessageId: 0, error: "destination rate limited",
    });
    return;
  }

  // Caption wrappers apply in copy mode only: Telegram cannot rewrite the caption of a
  // natively forwarded message, so forward mode ignores prefix, suffix and replacement.
  const options: Record<string, unknown> = {};
  if (caption !== null) {
    const wrapped = `${route.captionPrefix ?? ""}${caption}${route.captionSuffix ?? ""}`;
    options.caption = wrapped.slice(0, 1024);
  }

  // One delivery function per mode, so the journal records what was actually attempted.
  const send = (): Promise<unknown> =>
    route.deliveryMode === "forward"
      ? ctx.api.forwardMessage(route.destChatId, sourceChatId, message.message_id)
      : ctx.api.copyMessage(route.destChatId, sourceChatId, message.message_id, options);

  for (let attempt = 1; attempt <= 2; attempt += 1) {
    // The copy is a consequential external action, so its intent is journalled before the
    // call. A timeout lands as UNCERTAIN and is never retried: the copy may have landed.
    const outcome = await deps.journal.run(
      {
        actionRef: newActionRef("f"),
        updateId: Number(ctx.update.update_id ?? 0),
        actorId: Number((message.from as { id?: number } | undefined)?.id ?? 0),
        chatId: route.destChatId,
        engine: "relay",
        actionType: route.deliveryMode === "forward" ? "relay.forward" : "relay.copy",
        args: {
          route: route.routeId,
          source: sourceChatId,
          message: message.message_id,
          attempt,
          media: mediaTypeOf(message),
        },
        risk: "material",
        authStatus: "route_enabled",
        idempotencyKey: key,
      },
      send,
    );

    if (outcome.ok) {
      await deps.forwardEvents.record({
        routeId: route.routeId, dedupeKey: key, sourceChatId,
        sourceMessageId: message.message_id, destChatId: route.destChatId,
        status: "sent", attempts: attempt,
        telegramMessageId: Number((outcome.value as { message_id?: number } | undefined)?.message_id ?? 0),
        error: "",
      });
      return;
    }

    {
      const description = String(outcome.error ?? "unknown");
      const kind = outcome.state === "UNCERTAIN" ? "uncertain" : classifyFailure(description);
      const retry = shouldRetry(kind, attempt);
      if (!retry.retry) {
        // "uncertain" is never reported as failed and never retried: the copy may have
        // landed. Claiming either way would be a guess.
        await deps.forwardEvents.record({
          routeId: route.routeId, dedupeKey: key, sourceChatId,
          sourceMessageId: message.message_id, destChatId: route.destChatId,
          status: kind === "uncertain" ? "uncertain" : "failed",
          attempts: attempt, telegramMessageId: 0, error: description,
        });
        deps.log.warn("forward delivery failed", {
          route: route.routeId, kind, media: mediaTypeOf(message),
        });
        return;
      }
    }
  }
}

async function run(ctx: Context, deps: BotDeps, message: MessageLike | undefined): Promise<void> {
  try {
    if (!message || !ctx.chat) return;
    if (typeof message.text === "string" && message.text.startsWith("/")) return;

    const routes = await routesFor(ctx.chat.id, deps);
    if (routes.length === 0) return;

    for (const route of routes) {
      // Advanced filters first, then the original media/keyword/caption evaluation as the
      // fallback for rules created before those filters existed.
      const advanced = evaluateRule(toRuleView(route), message as never, {
        delivered: route.deliveryLimit > 0 ? (await deps.forwardEvents.count(route.routeId)).value : 0,
      });
      const decision = advanced.forward ? advanced : evaluateBasic(route, message);
      if (!decision.forward) continue;
      await deliver(ctx, deps, route, message, decision.caption);
    }
  } catch (error) {
    deps.log.warn("forwarding failed", { error: String(error).slice(0, 160) });
  }
}

/** Maps a stored route onto the pure evaluator's view. */
function toRuleView(route: ForwardRoute): RuleView {
  return {
    routeId: route.routeId,
    sourceChatId: route.sourceChatId,
    destChatId: route.destChatId,
    enabled: route.enabled,
    keywordsInclude: route.keywordsInclude,
    keywordsExclude: route.keywordsExclude,
    mediaTypes: route.mediaTypes,
    blockLinks: route.blockLinks,
    blockForwarded: route.blockForwarded,
    deliveryLimit: route.deliveryLimit,
    captionMode: route.captionMode,
    captionTemplate: route.captionTemplate,
    captionPrefix: route.captionPrefix,
    captionSuffix: route.captionSuffix,
  };
}

export function registerForwarding(bot: Composer<Context>, deps: BotDeps): void {
  bot.on("message", async (ctx, next) => {
    if (ctx.chat && (ctx.chat.type === "group" || ctx.chat.type === "supergroup")) {
      await run(ctx, deps, ctx.message as MessageLike | undefined);
    }
    return next();
  });

  // Registered so the source is complete if channel updates are ever enabled. It cannot
  // fire today: channel_post is not in allowed_updates.
  bot.on("channel_post", async (ctx, next) => {
    await run(ctx, deps, ctx.channelPost as MessageLike | undefined);
    return next();
  });
}
