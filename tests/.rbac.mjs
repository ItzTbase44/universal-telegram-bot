// src/lib/rbac.ts
var PLATFORM_ROLES = [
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
  "SUSPENDED_USER"
];
var ROLE_ALIASES = {
  REGISTERED_USER: "STANDARD_USER",
  RESTRICTED_USER: "SUSPENDED_USER",
  USER: "STANDARD_USER"
};
var ALL = [
  "owners.manage",
  "admins.manage",
  "roles.manage",
  "entitlements.manage",
  "communities.manage",
  "guard.manage",
  "relay.manage",
  "gate.manage",
  "flow.manage",
  "studio.publish",
  "vault.manage",
  "support.manage",
  "insight.view",
  "ai.use",
  "journal.view",
  "system.health"
];
var ROLE_PERMISSIONS = {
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
  SUSPENDED_USER: []
};
var RANK = {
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
  SUSPENDED_USER: 0
};
function isPlatformRole(value) {
  return typeof value === "string" && PLATFORM_ROLES.includes(value);
}
function parsePlatformRole(value) {
  const raw = String(value ?? "").trim().toUpperCase();
  if (isPlatformRole(raw)) return raw;
  return ROLE_ALIASES[raw] ?? "STANDARD_USER";
}
function roleRank(role) {
  return RANK[role];
}
function can(role, permission) {
  if (role === "SUSPENDED_USER") return false;
  return ROLE_PERMISSIONS[role].includes(permission);
}
function canAny(role, permissions) {
  return permissions.some((permission) => can(role, permission));
}
function isAssignable(role) {
  return role !== "SUPER_OWNER";
}
function canAssign(actorRole, targetRole) {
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
function isPlatformAdmin(role) {
  return roleRank(role) >= RANK.GLOBAL_ADMIN;
}
function roleLabel(role) {
  const labels = {
    SUPER_OWNER: ["Permanent super owner", "\u09B8\u09CD\u09A5\u09BE\u09AF\u09BC\u09C0 \u09B8\u09C1\u09AA\u09BE\u09B0 \u0993\u09A8\u09BE\u09B0", "\u0627\u0644\u0645\u0627\u0644\u0643 \u0627\u0644\u0623\u0639\u0644\u0649 \u0627\u0644\u062F\u0627\u0626\u0645"],
    GLOBAL_OWNER: ["Delegated owner", "\u09AA\u09CD\u09B0\u09A4\u09BF\u09A8\u09BF\u09A7\u09BF \u0993\u09A8\u09BE\u09B0", "\u0645\u0627\u0644\u0643 \u0645\u0641\u0648\u0651\u0636"],
    GLOBAL_ADMIN: ["Global administrator", "\u0997\u09CD\u09B2\u09CB\u09AC\u09BE\u09B2 \u0985\u09CD\u09AF\u09BE\u09A1\u09AE\u09BF\u09A8", "\u0645\u062F\u064A\u0631 \u0639\u0627\u0645"],
    SECURITY_ADMIN: ["Security administrator", "\u09A8\u09BF\u09B0\u09BE\u09AA\u09A4\u09CD\u09A4\u09BE \u0985\u09CD\u09AF\u09BE\u09A1\u09AE\u09BF\u09A8", "\u0645\u062F\u064A\u0631 \u0623\u0645\u0646"],
    AUTOMATION_ADMIN: ["Automation administrator", "\u0985\u099F\u09CB\u09AE\u09C7\u09B6\u09A8 \u0985\u09CD\u09AF\u09BE\u09A1\u09AE\u09BF\u09A8", "\u0645\u062F\u064A\u0631 \u0623\u062A\u0645\u062A\u0629"],
    CONTENT_ADMIN: ["Content administrator", "\u0995\u09A8\u099F\u09C7\u09A8\u09CD\u099F \u0985\u09CD\u09AF\u09BE\u09A1\u09AE\u09BF\u09A8", "\u0645\u062F\u064A\u0631 \u0645\u062D\u062A\u0648\u0649"],
    SUPPORT_ADMIN: ["Support administrator", "\u09B8\u09BE\u09AA\u09CB\u09B0\u09CD\u099F \u0985\u09CD\u09AF\u09BE\u09A1\u09AE\u09BF\u09A8", "\u0645\u062F\u064A\u0631 \u062F\u0639\u0645"],
    COMMUNITY_ADMIN: ["Community administrator", "\u0995\u09AE\u09BF\u0989\u09A8\u09BF\u099F\u09BF \u0985\u09CD\u09AF\u09BE\u09A1\u09AE\u09BF\u09A8", "\u0645\u062F\u064A\u0631 \u0645\u062C\u062A\u0645\u0639"],
    PREMIUM_USER: ["Premium user", "\u09AA\u09CD\u09B0\u09BF\u09AE\u09BF\u09AF\u09BC\u09BE\u09AE \u09AC\u09CD\u09AF\u09AC\u09B9\u09BE\u09B0\u0995\u09BE\u09B0\u09C0", "\u0645\u0633\u062A\u062E\u062F\u0645 \u0645\u0645\u064A\u0632"],
    STANDARD_USER: ["Standard user", "\u09B8\u09BE\u09A7\u09BE\u09B0\u09A3 \u09AC\u09CD\u09AF\u09AC\u09B9\u09BE\u09B0\u0995\u09BE\u09B0\u09C0", "\u0645\u0633\u062A\u062E\u062F\u0645 \u0639\u0627\u062F\u064A"],
    SUSPENDED_USER: ["Suspended", "\u09B8\u09CD\u09A5\u0997\u09BF\u09A4", "\u0645\u0648\u0642\u0648\u0641"]
  };
  const [en, bn, ar] = labels[role];
  return { en, bn, ar };
}
function suspensionBlocks(role, status) {
  return role === "SUSPENDED_USER" || String(status ?? "").toLowerCase() === "suspended";
}
export {
  PLATFORM_ROLES,
  ROLE_ALIASES,
  ROLE_PERMISSIONS,
  can,
  canAny,
  canAssign,
  isAssignable,
  isPlatformAdmin,
  isPlatformRole,
  parsePlatformRole,
  roleLabel,
  roleRank,
  suspensionBlocks
};
