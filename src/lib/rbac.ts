// Central RBAC. One place decides what a platform role may do.
//
// Four things stay separate on purpose: the platform role (this file), subscription
// entitlement (users.plan), community permission (Telegram's own administrators), and
// suspension (the SUSPENDED_USER role). A platform owner never inherits a community's
// administrator rights from this table, and a community admin never gains platform rights.

export const PLATFORM_ROLES = [
  "SUPER_OWNER",
  "GLOBAL_OWNER",
  "GLOBAL_ADMIN",
  "SECURITY_ADMIN",
  "AUTOMATION_ADMIN",
  "CONTENT_ADMIN",
  "SUPPORT_ADMIN",
  "COMMUNITY_ADMIN",
  "PREMIUM_USER",
  "STANDARD_USER",
  "SUSPENDED_USER",
] as const;

export type PlatformRole = (typeof PLATFORM_ROLES)[number];

/** Legacy rows keep working: the old coarse names map onto canonical roles on read. */
export const ROLE_ALIASES: Record<string, PlatformRole> = {
  REGISTERED_USER: "STANDARD_USER",
  RESTRICTED_USER: "SUSPENDED_USER",
  USER: "STANDARD_USER",
};

export type Permission =
  | "owners.manage"
  | "admins.manage"
  | "roles.manage"
  | "entitlements.manage"
  | "communities.manage"
  | "guard.manage"
  | "relay.manage"
  | "gate.manage"
  | "flow.manage"
  | "studio.publish"
  | "vault.manage"
  | "support.manage"
  | "insight.view"
  | "ai.use"
  | "journal.view"
  | "system.health";

const ALL: Permission[] = [
  "owners.manage", "admins.manage", "roles.manage", "entitlements.manage",
  "communities.manage", "guard.manage", "relay.manage", "gate.manage", "flow.manage",
  "studio.publish", "vault.manage", "support.manage", "insight.view", "ai.use",
  "journal.view", "system.health",
];

export const ROLE_PERMISSIONS: Record<PlatformRole, Permission[]> = {
  SUPER_OWNER: ALL,
  GLOBAL_OWNER: ALL.filter((permission) => permission !== "owners.manage"),
  GLOBAL_ADMIN: ["admins.manage", "roles.manage", "communities.manage", "guard.manage", "relay.manage", "gate.manage", "flow.manage", "studio.publish", "vault.manage", "support.manage", "insight.view", "ai.use", "journal.view", "system.health"],
  SECURITY_ADMIN: ["guard.manage", "gate.manage", "journal.view", "system.health"],
  AUTOMATION_ADMIN: ["relay.manage", "flow.manage", "journal.view", "system.health"],
  CONTENT_ADMIN: ["studio.publish", "vault.manage", "journal.view"],
  SUPPORT_ADMIN: ["support.manage", "insight.view"],
  COMMUNITY_ADMIN: ["communities.manage", "gate.manage", "insight.view"],
  PREMIUM_USER: ["ai.use", "insight.view"],
  STANDARD_USER: [],
  SUSPENDED_USER: [],
};

const RANK: Record<PlatformRole, number> = {
  SUPER_OWNER: 100,
  GLOBAL_OWNER: 80,
  GLOBAL_ADMIN: 60,
  SECURITY_ADMIN: 50,
  AUTOMATION_ADMIN: 50,
  CONTENT_ADMIN: 50,
  SUPPORT_ADMIN: 50,
  COMMUNITY_ADMIN: 40,
  PREMIUM_USER: 20,
  STANDARD_USER: 10,
  SUSPENDED_USER: 0,
};

export function isPlatformRole(value: unknown): value is PlatformRole {
  return typeof value === "string" && (PLATFORM_ROLES as readonly string[]).includes(value);
}

export function parsePlatformRole(value: unknown): PlatformRole {
  const raw = String(value ?? "").trim().toUpperCase();
  if (isPlatformRole(raw)) return raw;
  return ROLE_ALIASES[raw] ?? "STANDARD_USER";
}

export function roleRank(role: PlatformRole): number {
  return RANK[role];
}

/** A suspended account holds no permission, whatever else it was. */
export function can(role: PlatformRole, permission: Permission): boolean {
  if (role === "SUSPENDED_USER") return false;
  return ROLE_PERMISSIONS[role].includes(permission);
}

export function canAny(role: PlatformRole, permissions: Permission[]): boolean {
  return permissions.some((permission) => can(role, permission));
}

/** Permanent roots are never assigned through the bot; only the secured recovery path can. */
export function isAssignable(role: PlatformRole): boolean {
  return role !== "SUPER_OWNER";
}

/**
 * No one may hand out a role at or above their own rank, and only a super owner may create
 * another delegated owner. This is what stops self-promotion and privilege escalation.
 */
export function canAssign(
  actorRole: PlatformRole,
  targetRole: PlatformRole,
): { allowed: boolean; reason: string } {
  if (actorRole === "SUSPENDED_USER") return { allowed: false, reason: "a suspended account cannot assign roles" };
  if (!isAssignable(targetRole)) return { allowed: false, reason: "SUPER_OWNER is permanent and cannot be assigned here" };
  if (targetRole === "GLOBAL_OWNER" && actorRole !== "SUPER_OWNER") {
    return { allowed: false, reason: "only a permanent super owner may create a delegated owner" };
  }
  if (roleRank(actorRole) < roleRank(targetRole)) {
    return { allowed: false, reason: "that role is above your own authority" };
  }
  if (!can(actorRole, "roles.manage")) return { allowed: false, reason: "you cannot manage roles" };
  return { allowed: true, reason: "" };
}

export function isPlatformAdmin(role: PlatformRole): boolean {
  return roleRank(role) >= RANK.GLOBAL_ADMIN;
}

export function roleLabel(role: PlatformRole): { en: string; bn: string; ar: string } {
  const labels: Record<PlatformRole, [string, string, string]> = {
    SUPER_OWNER: ["Permanent super owner", "স্থায়ী সুপার ওনার", "المالك الأعلى الدائم"],
    GLOBAL_OWNER: ["Delegated owner", "প্রতিনিধি ওনার", "مالك مفوّض"],
    GLOBAL_ADMIN: ["Global administrator", "গ্লোবাল অ্যাডমিন", "مدير عام"],
    SECURITY_ADMIN: ["Security administrator", "নিরাপত্তা অ্যাডমিন", "مدير أمن"],
    AUTOMATION_ADMIN: ["Automation administrator", "অটোমেশন অ্যাডমিন", "مدير أتمتة"],
    CONTENT_ADMIN: ["Content administrator", "কনটেন্ট অ্যাডমিন", "مدير محتوى"],
    SUPPORT_ADMIN: ["Support administrator", "সাপোর্ট অ্যাডমিন", "مدير دعم"],
    COMMUNITY_ADMIN: ["Community administrator", "কমিউনিটি অ্যাডমিন", "مدير مجتمع"],
    PREMIUM_USER: ["Premium user", "প্রিমিয়াম ব্যবহারকারী", "مستخدم مميز"],
    STANDARD_USER: ["Standard user", "সাধারণ ব্যবহারকারী", "مستخدم عادي"],
    SUSPENDED_USER: ["Suspended", "স্থগিত", "موقوف"],
  };
  const [en, bn, ar] = labels[role];
  return { en, bn, ar };
}

/** Suspension is a separate axis from role rank: it blocks everything, everywhere. */
export function suspensionBlocks(role: PlatformRole, status: string): boolean {
  return role === "SUSPENDED_USER" || String(status ?? "").toLowerCase() === "suspended";
}
