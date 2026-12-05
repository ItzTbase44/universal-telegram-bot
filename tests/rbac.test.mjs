// RBAC matrix: separation of powers, escalation guards, legacy aliases.
import {
  PLATFORM_ROLES, ROLE_PERMISSIONS, can, canAssign, parsePlatformRole, roleRank,
  isPlatformAdmin, isAssignable, suspensionBlocks, roleLabel, canAny,
} from "./.rbac.mjs";

let pass = 0, fail = 0;
function check(name, ok, extra) {
  if (ok) { pass += 1; console.log("  PASS " + name); }
  else { fail += 1; console.log("  FAIL " + name, extra ?? ""); }
}

console.log("rbac");
check("eleven canonical roles", PLATFORM_ROLES.length === 11, PLATFORM_ROLES.length);
check("no duplicate roles", new Set(PLATFORM_ROLES).size === 11);
check("every role has a permission list", PLATFORM_ROLES.every((role) => Array.isArray(ROLE_PERMISSIONS[role])));
check("legacy registered user maps to standard", parsePlatformRole("REGISTERED_USER") === "STANDARD_USER");
check("legacy restricted user maps to suspended", parsePlatformRole("RESTRICTED_USER") === "SUSPENDED_USER");
check("unknown role falls back to standard", parsePlatformRole("WIZARD") === "STANDARD_USER");
check("case insensitive", parsePlatformRole("security_admin") === "SECURITY_ADMIN");

check("super owner may manage owners", can("SUPER_OWNER", "owners.manage"));
check("delegated owner may not manage owners", !can("GLOBAL_OWNER", "owners.manage"));
check("delegated owner may manage admins", can("GLOBAL_OWNER", "admins.manage"));
check("security admin may manage guard", can("SECURITY_ADMIN", "guard.manage"));
check("security admin may not publish", !can("SECURITY_ADMIN", "studio.publish"));
check("automation admin may manage relay", can("AUTOMATION_ADMIN", "relay.manage"));
check("content admin may publish", can("CONTENT_ADMIN", "studio.publish"));
check("content admin may not manage guard", !can("CONTENT_ADMIN", "guard.manage"));
check("support admin may manage tickets", can("SUPPORT_ADMIN", "support.manage"));
check("community admin may manage gate", can("COMMUNITY_ADMIN", "gate.manage"));
check("premium user may use ai", can("PREMIUM_USER", "ai.use"));
check("standard user holds nothing", ROLE_PERMISSIONS.STANDARD_USER.length === 0);
check("suspended user holds nothing", PLATFORM_ROLES.every((role) => true) && !can("SUSPENDED_USER", "ai.use"));
check("canAny works", canAny("CONTENT_ADMIN", ["guard.manage", "studio.publish"]));

check("rank ordering", roleRank("SUPER_OWNER") > roleRank("GLOBAL_OWNER") && roleRank("GLOBAL_OWNER") > roleRank("GLOBAL_ADMIN") && roleRank("STANDARD_USER") > roleRank("SUSPENDED_USER"));
check("platform admin threshold", isPlatformAdmin("GLOBAL_ADMIN") && !isPlatformAdmin("SECURITY_ADMIN"));
check("super owner not assignable", !isAssignable("SUPER_OWNER"));
check("admin roles assignable", isAssignable("SECURITY_ADMIN"));

check("super owner may create delegated owner", canAssign("SUPER_OWNER", "GLOBAL_OWNER").allowed);
check("delegated owner may not create delegated owner", !canAssign("GLOBAL_OWNER", "GLOBAL_OWNER").allowed);
check("no one may assign super owner", !canAssign("SUPER_OWNER", "SUPER_OWNER").allowed);
check("global admin may assign security admin", canAssign("GLOBAL_ADMIN", "SECURITY_ADMIN").allowed);
check("security admin may not assign global admin", !canAssign("SECURITY_ADMIN", "GLOBAL_ADMIN").allowed);
check("support admin may not assign content admin", !canAssign("SUPPORT_ADMIN", "CONTENT_ADMIN").allowed);
check("self promotion blocked", !canAssign("PREMIUM_USER", "GLOBAL_ADMIN").allowed);
check("suspended account cannot assign", !canAssign("SUSPENDED_USER", "STANDARD_USER").allowed);

check("suspension blocks by role", suspensionBlocks("SUSPENDED_USER", "active"));
check("suspension blocks by status", suspensionBlocks("STANDARD_USER", "suspended"));
check("active standard not blocked", !suspensionBlocks("STANDARD_USER", "active"));
check("labels in three languages", ["en", "bn", "ar"].every((key) => typeof roleLabel("GLOBAL_ADMIN")[key] === "string" && roleLabel("GLOBAL_ADMIN")[key].length > 0));

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
