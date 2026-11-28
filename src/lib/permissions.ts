// Role and permission model shared by every module.
//
// Roles are resolved from storage or Telegram, never from callback data or a menu.
// A missing role is "member": the least privileged answer, so a lookup failure can
// never widen access.

export type Role = "owner" | "super_admin" | "group_admin" | "moderator" | "trusted" | "member";

export type Permission =
  | "view_settings"
  | "edit_settings"
  | "manage_warnings"
  | "manage_filters"
  | "manage_moderators"
  | "moderate_members"
  | "view_logs"
  | "manage_automation"
  | "manage_channels"
  | "manage_forwarding"
  | "broadcast";

const ALL: Permission[] = [
  "view_settings", "edit_settings", "manage_warnings", "manage_filters",
  "manage_moderators", "moderate_members", "view_logs", "manage_automation",
  "manage_channels", "manage_forwarding", "broadcast",
];

/** Most privileged first. Used to pick the strongest role a user holds. */
const RANK: Role[] = ["owner", "super_admin", "group_admin", "moderator", "trusted", "member"];

const MATRIX: Record<Role, Permission[]> = {
  owner: ALL,
  super_admin: [
    "view_settings", "edit_settings", "manage_warnings", "manage_filters",
    "manage_moderators", "moderate_members", "view_logs", "manage_automation",
    "manage_channels", "manage_forwarding",
  ],
  group_admin: [
    "view_settings", "edit_settings", "manage_warnings", "manage_filters",
    "manage_moderators", "moderate_members", "view_logs", "manage_automation",
    "manage_forwarding",
  ],
  moderator: ["view_settings", "manage_warnings", "moderate_members", "view_logs"],
  trusted: ["view_settings"],
  member: [],
};

export function permissionsFor(role: Role): Set<Permission> {
  return new Set(MATRIX[role] ?? []);
}

export function hasPermission(role: Role, permission: Permission): boolean {
  return (MATRIX[role] ?? []).includes(permission);
}

/** The strongest role in a set, so merged roles never lose privilege or invent it. */
export function strongestRole(roles: Role[]): Role {
  for (const candidate of RANK) {
    if (roles.includes(candidate)) return candidate;
  }
  return "member";
}

/** True when the role may change configuration for the group it belongs to. */
export function canConfigure(role: Role): boolean {
  return hasPermission(role, "edit_settings");
}

/**
 * A stored role string is untrusted input: anything unrecognised becomes "member"
 * rather than being coerced upward.
 */
export function parseRole(value: unknown): Role {
  const raw = String(value ?? "").trim().toLowerCase();
  return (RANK as string[]).includes(raw) ? (raw as Role) : "member";
}

export const ROLE_LABELS: Record<Role, string> = {
  owner: "Owner",
  super_admin: "Super admin",
  group_admin: "Group admin",
  moderator: "Moderator",
  trusted: "Trusted member",
  member: "Member",
};
