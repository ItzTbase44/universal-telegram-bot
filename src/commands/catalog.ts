export interface CommandSpec {
  command: string;
  description: string;
  ownerOnly: boolean;
}

/** Single source of truth for /help and for the Telegram command menu. */
export const COMMANDS: CommandSpec[] = [
  { command: "start", description: "Introduce the bot and show your Telegram user ID", ownerOnly: false },
  { command: "help", description: "List commands and module status", ownerOnly: false },
  { command: "id", description: "Show the current user, chat and topic IDs", ownerOnly: false },
  { command: "ping", description: "Report runtime health and build info", ownerOnly: false },
  { command: "status", description: "Show which modules are live and which are pending", ownerOnly: true },
  { command: "panel", description: "Owner control center", ownerOnly: true },
  { command: "register", description: "Register this group with the bot", ownerOnly: true },
  { command: "unregister", description: "Remove this group from the bot", ownerOnly: true },
];
