// src/lib/permissions.ts
var ALL = [
  "view_settings",
  "edit_settings",
  "manage_warnings",
  "manage_filters",
  "manage_moderators",
  "moderate_members",
  "view_logs",
  "manage_automation",
  "manage_channels",
  "manage_forwarding",
  "broadcast"
];
var RANK = ["owner", "super_admin", "group_admin", "moderator", "trusted", "member"];
var MATRIX = {
  owner: ALL,
  super_admin: [
    "view_settings",
    "edit_settings",
    "manage_warnings",
    "manage_filters",
    "manage_moderators",
    "moderate_members",
    "view_logs",
    "manage_automation",
    "manage_channels",
    "manage_forwarding"
  ],
  group_admin: [
    "view_settings",
    "edit_settings",
    "manage_warnings",
    "manage_filters",
    "manage_moderators",
    "moderate_members",
    "view_logs",
    "manage_automation",
    "manage_forwarding"
  ],
  moderator: ["view_settings", "manage_warnings", "moderate_members", "view_logs"],
  trusted: ["view_settings"],
  member: []
};
function permissionsFor(role) {
  return new Set(MATRIX[role] ?? []);
}
function hasPermission(role, permission) {
  return (MATRIX[role] ?? []).includes(permission);
}
function strongestRole(roles) {
  for (const candidate of RANK) {
    if (roles.includes(candidate)) return candidate;
  }
  return "member";
}
function canConfigure(role) {
  return hasPermission(role, "edit_settings");
}
function parseRole(value) {
  const raw = String(value ?? "").trim().toLowerCase();
  return RANK.includes(raw) ? raw : "member";
}
var ROLE_LABELS = {
  owner: "Owner",
  super_admin: "Super admin",
  group_admin: "Group admin",
  moderator: "Moderator",
  trusted: "Trusted member",
  member: "Member"
};
export {
  ROLE_LABELS,
  canConfigure,
  hasPermission,
  parseRole,
  permissionsFor,
  strongestRole
};
