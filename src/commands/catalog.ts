// Single source of truth for commands, their scope and their menu text.
// scripts/set-commands.mjs imports scopes.json directly, so the Telegram menus and
// the /help output cannot drift apart.
import SCOPES from "./scopes.json";

export type CommandScope = "public" | "group" | "groupAdmin" | "ownerGroup" | "owner";

export interface CommandSpec {
  command: string;
  description: string;
  scope: CommandScope;
  ownerOnly: boolean;
}

const DESCRIPTIONS: Record<string, string> = {
  start: "Start the bot and show your Telegram ID",
  guard: "Security center: mode, anti-raid evidence, incidents",
  relay: "Auto forwarding: rules, delivery history, test forward",
  owners: "Permanent super owners",
  addowner: "Delegate a global owner",
  removeowner: "Revoke a delegated owner",
  premium: "Show your entitlements",
  grantpremium: "Grant lifetime premium",
  revokepremium: "Revoke premium",
  studio: "Compose, preview and publish a post",
  insight: "Reports counted from stored evidence",
  flow: "Event-driven automations for this community",
  tickets: "Support queue summary for owners",
  vault: "Store and retrieve Telegram files",
  support: "Open or manage support tickets",
  roles: "Role matrix",
  setrole: "Assign a platform role to a registered user",
  ai: "AI interpretation and proposals",
  gate: "Join requests, approval policy, invite links",
  help: "Show available commands",
  menu: "Open the NEXUS main menu",
  cancel: "Cancel the current operation",
  admin: "Open the owner console",
  communities: "Browse the communities you administer",
  config: "Community configuration",
  permissions: "Permission Doctor for this community",
  dna: "Community DNA: history, compare, restore, export, import",
  templates: "Guided templates with a real preview before applying",
  topics: "Forum topic manager",
  actions: "Action journal and recovery",
  sync: "Synchronize the Telegram command menu",
  reliability: "Reliability center",
  health: "System health check",
  id: "Show your Telegram user and chat ID",
  ping: "Check responsiveness and build info",
  rules: "Show this group's rules",
  appeal: "Appeal a moderation action",
  welcome: "Welcome message settings (admin)",
  goodbye: "Goodbye message settings (admin)",
  setrules: "Set this group's rules (admin)",
  groupinfo: "Group information (admin)",
  admins: "Administrators and roles (admin)",
  settings: "Group settings overview (admin)",
  groupstats: "Group statistics (admin)",
  setlang: "Set the group language (admin)",
  channel: "Channel manager overview",
  addchannel: "Register a channel",
  channels: "List registered channels",
  channelinfo: "Channel information",
  channelsettings: "Channel settings",
  removechannel: "Unregister a channel",
  forward: "Auto forward overview",
  addroute: "Create a forward route",
  routes: "List forward routes",
  editroute: "Change a route setting",
  delroute: "Disable a forward route",
  routeinfo: "Route detail and history",
  warn: "Warn a member (admin)",
  warnings: "Show a member's warnings (admin)",
  unwarn: "Remove a member's latest warning (admin)",
  antispam: "Anti-spam mode and thresholds (admin)",
  filters: "Content filter settings (admin)",
  addfilter: "Add a filter rule (admin)",
  removefilter: "Remove a filter rule (admin)",
  links: "Link policy and domain rules (admin)",
  mute: "Mute a member (admin)",
  unmute: "Lift a mute (admin)",
  kick: "Kick a member (admin)",
  ban: "Ban a member (admin)",
  unban: "Lift a ban (admin)",
  moderation: "Moderation settings and opt-in (admin)",
  history: "Recent moderation events (admin)",
  appeals: "Review member appeals (admin)",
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
    ownerOnly: scope === "owner" || scope === "ownerGroup",
  }));
}

export const COMMANDS: CommandSpec[] = [
  ...build("public", SCOPES.public),
  ...build("group", SCOPES.group),
  ...build("groupAdmin", SCOPES.groupAdmin),
  ...build("ownerGroup", SCOPES.ownerGroup),
  ...build("owner", SCOPES.owner),
];
