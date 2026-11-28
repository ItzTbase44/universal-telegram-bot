import { hasPermission, parseRole, permissionsFor, strongestRole, canConfigure } from "./.permissions.mjs";

let pass = 0, fail = 0;
const check = (n, c, d = "") => { if (c) { pass++; console.log(`  PASS ${n}`); } else { fail++; console.log(`  FAIL ${n} ${d}`); } };

check("owner has every permission", permissionsFor("owner").size === 11);
check("member has none", permissionsFor("member").size === 0);
check("member cannot configure", canConfigure("member") === false);
check("group admin can configure", canConfigure("group_admin") === true);
check("trusted cannot moderate", hasPermission("trusted", "moderate_members") === false);
check("moderator can moderate", hasPermission("moderator", "moderate_members") === true);
check("unknown role parses to member", parseRole("root") === "member", parseRole("root"));
check("empty role parses to member", parseRole(undefined) === "member");
check("role parsing is case insensitive", parseRole("Owner") === "owner");
check("strongest role wins", strongestRole(["member", "moderator", "group_admin"]) === "group_admin");
check("no roles means member", strongestRole([]) === "member");

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
