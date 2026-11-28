// Applies the BotFather command menus for every scope.
// Command names come from src/commands/scopes.json, the same file the runtime catalog
// reads, so the menu can never list a command the bot does not have.
// Descriptions are mirrored from src/commands/catalog.ts and guarded by
// tests/menu_consistency.ts.
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
export const SCOPES = JSON.parse(
  readFileSync(join(here, "..", "src", "commands", "scopes.json"), "utf8"),
);

export const DESCRIPTIONS = {
  start: "Start the bot and show your Telegram ID",
  help: "Show available commands",
  id: "Show your Telegram user and chat ID",
  ping: "Check responsiveness and build info",
  rules: "Show this group's rules",
  warn: "Warn a member (admin)",
  warnings: "Show a member's warnings (admin)",
  unwarn: "Remove a member's latest warning (admin)",
  register: "Register this group (owner)",
  unregister: "Unregister this group (owner)",
  panel: "Open the control center",
  status: "System status and modules",
  groups: "List registered groups",
  logs: "Recent activity and audit log",
};

const entries = (names) =>
  names.map((command) => ({ command, description: DESCRIPTIONS[command] ?? command }));

const PUBLIC = entries(SCOPES.public);
const GROUP_MEMBER = entries([...SCOPES.public, ...SCOPES.group]);
const GROUP_ADMIN = entries([
  ...SCOPES.public, ...SCOPES.group, ...SCOPES.groupAdmin, ...SCOPES.ownerGroup,
]);
const OWNER = entries([...SCOPES.public, ...SCOPES.owner]);

/** Menus to apply, in order. Owner chat scopes override the private default. */
export function plan(ownerIds) {
  const menus = [
    { label: "default", scope: { type: "default" }, commands: PUBLIC },
    { label: "all_private_chats", scope: { type: "all_private_chats" }, commands: PUBLIC },
    { label: "all_group_chats", scope: { type: "all_group_chats" }, commands: GROUP_MEMBER },
    {
      label: "all_chat_administrators",
      scope: { type: "all_chat_administrators" },
      commands: GROUP_ADMIN,
    },
  ];
  for (const id of ownerIds) {
    menus.push({
      label: `owner chat ${id}`,
      scope: { type: "chat", chat_id: id },
      commands: OWNER,
    });
  }
  return menus;
}

async function api(token, method, body) {
  const res = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  const json = await res.json();
  if (!json.ok) throw new Error(`${method} failed: ${json.description}`);
  return json.result;
}

async function main() {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  if (!token) throw new Error("TELEGRAM_BOT_TOKEN is not set");
  const ownerIds = (process.env.TELEGRAM_OWNER_IDS || "")
    .split(/[,\s]+/)
    .filter(Boolean)
    .map(Number)
    .filter((n) => Number.isSafeInteger(n) && n > 0);

  // Clear every scope first so nothing from a previous bot survives anywhere.
  for (const scope of [
    { type: "default" },
    { type: "all_private_chats" },
    { type: "all_group_chats" },
    { type: "all_chat_administrators" },
  ]) {
    await api(token, "deleteMyCommands", { scope });
  }

  for (const menu of plan(ownerIds)) {
    await api(token, "setMyCommands", { commands: menu.commands, scope: menu.scope });
    console.log(`  ${menu.label.padEnd(22)} ${menu.commands.length} command(s)`);
  }
}

if (process.argv[1] && process.argv[1].endsWith("set-commands.mjs")) {
  main().catch((error) => {
    console.error(String(error));
    process.exit(1);
  });
}
