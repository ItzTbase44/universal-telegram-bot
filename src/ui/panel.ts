// Every screen rendered by the control center. Each one is backed by real data.
// A screen is returned, never sent, so navigation stays inside one message.
import { FEATURES } from "../features/registry";
import type { AuditRow } from "../lib/audit-log";
import type { GroupConfig } from "../lib/groups";
import type { BuildInfo } from "../version";

export interface Button {
  text: string;
  callback_data: string;
}

export interface Screen {
  text: string;
  keyboard?: { inline_keyboard: Button[][] };
}

const STARTED_AT = Date.now();

const esc = (value: string): string =>
  value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

const onoff = (value: boolean): string => (value ? "on" : "off");

export const BRAND = "IT'z GCM";

function uptime(): string {
  const seconds = Math.floor((Date.now() - STARTED_AT) / 1000);
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m`;
  return `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
}

function counts(groups: GroupConfig[]) {
  return {
    total: groups.length,
    active: groups.filter((g) => g.status === "active").length,
    enforced: groups.filter((g) => g.enforcementEnabled).length,
    missingPermissions: groups.filter((g) => !g.permissionsOk).length,
  };
}

const backTo = (target: string, label = "◀️ Back"): Button[] => [
  { text: label, callback_data: target },
];

export function homeScreen(
  groups: GroupConfig[],
  build: BuildInfo,
  botUsername: string,
): Screen {
  const c = counts(groups);
  return {
    text: [
      `🛡️ <b>${BRAND} — CONTROL CENTER</b>`,
      "",
      "System status: <b>Online</b>",
      `Bot: @${esc(botUsername)}`,
      `Build: ${build.version} · phase ${build.phase}`,
      `Uptime: ${uptime()}`,
      "",
      `Registered groups: <b>${c.total}</b>`,
      `Active groups: <b>${c.active}</b>`,
    ].join("\n"),
    keyboard: {
      inline_keyboard: [
        [{ text: "👥 Group Manager", callback_data: "panel:groups" }],
        [
          { text: "📊 System Status", callback_data: "panel:status" },
          { text: "📋 Activity Logs", callback_data: "panel:logs" },
        ],
        [{ text: "🛡️ Security", callback_data: "panel:security" }],
        [
          { text: "❓ Help", callback_data: "panel:help" },
          { text: "🔄 Refresh", callback_data: "panel:refresh" },
        ],
        [{ text: "✖️ Close", callback_data: "nav:close" }],
      ],
    },
  };
}

export function groupsScreen(groups: GroupConfig[]): Screen {
  const c = counts(groups);
  return {
    text: [
      "👥 <b>GROUP MANAGER</b>",
      "",
      `Registered: <b>${c.total}</b>`,
      `Active: <b>${c.active}</b>`,
      `Enforcement enabled: <b>${c.enforced}</b>`,
      "",
      c.total === 0
        ? "No groups registered yet. Add the bot to a group as administrator, then send /register there."
        : "Open a group to see its saved configuration.",
    ].join("\n"),
    keyboard: {
      inline_keyboard: [
        [{ text: "📋 Registered Groups", callback_data: "group:list" }],
        [{ text: "📜 Group Rules", callback_data: "group:ruleslist" }],
        backTo("panel:home"),
      ],
    },
  };
}

export function groupListScreen(groups: GroupConfig[]): Screen {
  const rows: Button[][] = groups.slice(0, 8).map((group) => [
    {
      text: `${group.status === "active" ? "🟢" : "⚪️"} ${(group.title || String(group.chatId)).slice(0, 26)}`,
      callback_data: `group:view:${group.chatId}`,
    },
  ]);
  if (rows.length === 0) rows.push([{ text: "No groups registered", callback_data: "panel:groups" }]);
  rows.push(backTo("panel:groups"));
  return {
    text: ["📋 <b>REGISTERED GROUPS</b>", "", `${groups.length} group(s). Tap one to inspect.`].join("\n"),
    keyboard: { inline_keyboard: rows },
  };
}

export function groupViewScreen(group: GroupConfig): Screen {
  return {
    text: [
      `👥 <b>${esc(group.title || "Untitled group")}</b>`,
      `<code>${group.chatId}</code> · ${esc(group.chatType || "unknown")}`,
      "",
      `Status: <b>${esc(group.status)}</b>`,
      `Dry run: <b>${onoff(group.dryRun)}</b>`,
      `Enforcement: <b>${onoff(group.enforcementEnabled)}</b>`,
      "",
      "<b>Detection</b>",
      `Anti-spam: ${onoff(group.antispamEnabled)}`,
      `Anti-link: ${onoff(group.antilinkEnabled)}`,
      `Welcome: ${onoff(group.welcomeEnabled)}`,
      `Warn limit: ${group.warnLimit}`,
      "",
      `<b>Bot permissions</b>: ${group.permissionsOk ? "ok" : "missing"}`,
      `<i>${esc(group.permissionsDetail || "not checked")}</i>`,
      `Config version: ${group.configVersion}`,
      "",
      "<i>Read-only in this build. No moderation action can run.</i>",
    ].join("\n"),
    keyboard: {
      inline_keyboard: [
        [{ text: "📜 Group Rules", callback_data: `group:rules:${group.chatId}` }],
        backTo("group:list"),
      ],
    },
  };
}

export function rulesListScreen(groups: GroupConfig[]): Screen {
  const rows: Button[][] = groups.slice(0, 8).map((group) => [
    {
      text: `${group.rulesText ? "📜" : "➖"} ${(group.title || String(group.chatId)).slice(0, 26)}`,
      callback_data: `group:rules:${group.chatId}`,
    },
  ]);
  if (rows.length === 0) rows.push([{ text: "No groups registered", callback_data: "panel:groups" }]);
  rows.push(backTo("panel:groups"));
  return {
    text: [
      "📜 <b>GROUP RULES</b>",
      "",
      "📜 rules set · ➖ not set",
      "Rules are edited inside the group in a later phase.",
    ].join("\n"),
    keyboard: { inline_keyboard: rows },
  };
}

export function groupRulesScreen(group: GroupConfig): Screen {
  return {
    text: [
      `📜 <b>RULES — ${esc(group.title || String(group.chatId))}</b>`,
      "",
      group.rulesText ? esc(group.rulesText) : "<i>No rules configured for this group yet.</i>",
    ].join("\n"),
    keyboard: {
      inline_keyboard: [
        [{ text: "👥 Group Details", callback_data: `group:view:${group.chatId}` }],
        backTo("group:ruleslist"),
      ],
    },
  };
}

export function statusScreen(groups: GroupConfig[], build: BuildInfo): Screen {
  const c = counts(groups);
  const live = FEATURES.filter((feature) => feature.implemented);
  const pending = FEATURES.filter((feature) => !feature.implemented);
  return {
    text: [
      "📊 <b>SYSTEM STATUS</b>",
      "",
      "Runtime: <b>Online</b>",
      `Build: ${build.version} · phase ${build.phase}`,
      `Uptime: ${uptime()}`,
      `Groups: ${c.total} registered · ${c.active} active`,
      "",
      "<b>Live modules</b>",
      ...live.map((feature) => `✅ ${esc(feature.name)}`),
      "",
      "<b>Not built yet</b>",
      ...pending.map((feature) => `▫️ ${esc(feature.name)} (phase ${feature.phase})`),
    ].join("\n"),
    keyboard: { inline_keyboard: [[{ text: "🔄 Refresh", callback_data: "panel:status" }], backTo("panel:home")] },
  };
}

export function logsScreen(rows: AuditRow[]): Screen {
  const body = rows.length === 0
    ? ["<i>No audit events recorded yet.</i>"]
    : rows.map((row) => {
        const when = row.at ? row.at.replace("T", " ").slice(0, 19) : "unknown";
        const mark = row.outcome === "allowed" ? "✅" : row.outcome === "denied" ? "⛔" : "⚠️";
        const dry = row.dryRun ? " · dry" : "";
        return `${mark} <code>${when}</code>\n   ${esc(row.action)}${dry} · ${esc(row.outcome)}`;
      });
  return {
    text: ["📋 <b>ACTIVITY LOGS</b>", "", `Latest ${rows.length} event(s).`, "", ...body].join("\n"),
    keyboard: { inline_keyboard: [[{ text: "🔄 Refresh", callback_data: "panel:logs" }], backTo("panel:home")] },
  };
}

export function securityScreen(groups: GroupConfig[], ownerCount: number): Screen {
  const c = counts(groups);
  return {
    text: [
      "🛡️ <b>SECURITY</b>",
      "",
      `Owners configured: <b>${ownerCount}</b>`,
      "Webhook secret: <b>enforced</b>",
      "Owner gate: <b>server-side on every command</b>",
      "Default posture: <b>dry run on, enforcement off</b>",
      "",
      `<b>Groups missing bot permissions</b>: ${c.missingPermissions}`,
      c.missingPermissions > 0
        ? "<i>Those groups cannot be moderated until the bot is granted delete messages and restrict members.</i>"
        : "<i>All registered groups have the required bot permissions.</i>",
    ].join("\n"),
    keyboard: { inline_keyboard: [[{ text: "👥 Group Manager", callback_data: "panel:groups" }], backTo("panel:home")] },
  };
}

export function helpScreen(owner: boolean, inGroup: boolean): Screen {
  const lines = [
    "❓ <b>HELP</b>",
    "",
    "<b>Everyone</b>",
    "/start · /help · /id · /ping",
  ];
  if (inGroup) lines.push("/rules — this group's rules");
  if (owner) {
    lines.push("", "<b>Owner, private chat</b>", "/panel · /status · /groups · /logs");
    if (inGroup) lines.push("", "<b>Owner, in a group</b>", "/register · /unregister");
  }
  lines.push("", "<i>No moderation enforcement exists in this build.</i>");
  return {
    text: lines.join("\n"),
    keyboard: { inline_keyboard: [backTo("nav:back")] },
  };
}

export function expiredScreen(): Screen {
  return {
    text: [
      "⌛ <b>This menu is out of date.</b>",
      "",
      "The control center was updated. Send /panel to open a fresh one.",
    ].join("\n"),
  };
}
