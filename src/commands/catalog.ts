// Single source of truth for commands, their scope and their menu text.
// scripts/set-commands.mjs imports scopes.json directly, so the Telegram menus and
// the /help output can never drift apart.
import SCOPES from "./scopes.json";

export type CommandScope = "public" | "group" | "owner";

export interface CommandSpec {
  command: string;
  description: string;
  scope: CommandScope;
  ownerOnly: boolean;
}

const DESCRIPTIONS: Record<string, string> = {
  start: "Start the bot and show your Telegram ID",
  help: "Show available commands",
  id: "Show your Telegram user and chat ID",
  ping: "Check responsiveness and build info",
  rules: "Show this group's rules",
  register: "Register this group (owner)",
  unregister: "Unregister this group (owner)",
  panel: "Open the control center",
  status: "System status and modules",
  groups: "List registered groups",
  logs: "Recent activity and audit log",
};

function build(scope: CommandScope, names: string[]): CommandSpec[] {
  return names.map((command) => ({
    command,
    description: DESCRIPTIONS[command] ?? command,
    scope,
    ownerOnly: scope === "owner",
  }));
}

export const COMMANDS: CommandSpec[] = [
  ...build("public", SCOPES.public),
  ...build("group", SCOPES.group),
  ...build("owner", SCOPES.owner),
];

export const PUBLIC_NAMES: string[] = SCOPES.public;
export const GROUP_NAMES: string[] = SCOPES.group;
export const OWNER_NAMES: string[] = SCOPES.owner;
