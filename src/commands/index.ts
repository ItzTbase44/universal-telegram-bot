import type { Composer, Context } from "grammy/web";
import type { BotDeps } from "../types";
import { registerHelp } from "./help";
import { registerId } from "./id";
import { registerPing } from "./ping";
import { registerStart } from "./start";

export function registerCommands(bot: Composer<Context>, deps: BotDeps): void {
  registerStart(bot, deps);
  registerHelp(bot, deps);
  registerId(bot, deps);
  registerPing(bot, deps);
}
