import { Bot } from "grammy/web";
import type { BotFullInfo } from "grammy/types";
import { registerCommands } from "./commands";
import { FEATURES } from "./features/registry";
import { auditInbound } from "./middleware/audit";
import { guardMembershipEvents } from "./middleware/guard-events";
import { flowEvents } from "./middleware/flow-events";
import type { BotDeps } from "./types";

export interface CreateBotOptions {
  /** Pre-seeded identity so tests and probes never call getMe. */
  botInfo?: BotFullInfo;
}

export function createBot(deps: BotDeps, options: CreateBotOptions = {}): Bot {
  if (!deps.config.botToken) {
    throw new Error("TELEGRAM_BOT_TOKEN is not configured");
  }

  const bot = new Bot(deps.config.botToken);
  if (options.botInfo) bot.botInfo = options.botInfo;

  bot.use(auditInbound(deps));
  bot.use(guardMembershipEvents(deps));
  bot.use(flowEvents(deps));
  registerCommands(bot, deps);

  for (const feature of FEATURES) {
    if (feature.implemented) feature.register(bot, deps);
  }

  bot.catch((error) => {
    deps.log.error("update handler failed", {
      error: error.message,
      update_id: error.ctx.update.update_id,
    });
  });

  return bot;
}

// Re-exported for the integration suite so it exercises the real AES-256-GCM implementation.
export { keyStatus, openInvite, sealInvite } from "./lib/invite-crypto";
