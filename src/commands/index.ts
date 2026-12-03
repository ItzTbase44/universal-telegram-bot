import type { Composer, Context } from "grammy/web";
import type { BotDeps } from "../types";
import { registerHelp } from "./help";
import { registerId } from "./id";
import { registerOwnerCommands } from "./owner";
import { registerPing } from "./ping";
import { registerRules } from "./rules";
import { registerStart } from "./start";
import { registerAntiSpamCommand } from "./antispam";
import { registerFilterCommands } from "./filters";
import { registerModerationCommands } from "./moderation";
import { registerWelcomeCommands } from "./welcome";
import { registerGroupCommands } from "./group";
import { registerChannelCommands } from "./channel";
import { registerForwardCommands } from "./forward";
import { registerWarningCommands } from "./warnings";
import { registerNexusCommands } from "./nexus";
import { registerCommunityCommands } from "./communities";
import { registerDnaCommands } from "./dna";

export function registerCommands(bot: Composer<Context>, deps: BotDeps): void {
  registerNexusCommands(bot, deps);
  registerCommunityCommands(bot, deps);
  registerDnaCommands(bot, deps);
  registerStart(bot, deps);
  registerHelp(bot, deps);
  registerId(bot, deps);
  registerPing(bot, deps);
  registerRules(bot, deps);
  registerWarningCommands(bot, deps);
  registerAntiSpamCommand(bot, deps);
  registerFilterCommands(bot, deps);
  registerModerationCommands(bot, deps);
  registerWelcomeCommands(bot, deps);
  registerGroupCommands(bot, deps);
  registerChannelCommands(bot, deps);
  registerForwardCommands(bot, deps);
  registerOwnerCommands(bot, deps);
}
