// Permanent dual super owner system: equal authority, protection, entitlements.
import {
  isSuperOwner, entitlementsFor, protectRoot, forbidSelfAction, ownerRoster, OWNER_ENTITLEMENTS,
} from "./.superowners.mjs";

let pass = 0, fail = 0;
const check = (n, c, d = "") => { if (c) { pass++; console.log(`  PASS ${n}`); } else { fail++; console.log(`  FAIL ${n} ${d}`); } };
const ROOTS = [8435391488, 9052925280];

console.log("identity");
check("both roots recognised", isSuperOwner(ROOTS, 8435391488) && isSuperOwner(ROOTS, 9052925280));
check("outsider is not a root", !isSuperOwner(ROOTS, 12345));
check("null is never a root", !isSuperOwner(ROOTS, null) && !isSuperOwner(ROOTS, undefined));
check("string id is coerced", isSuperOwner(ROOTS, "9052925280"));

console.log("entitlements");
check("both roots get lifetime premium", entitlementsFor(ROOTS, 8435391488)?.plan === "LIFETIME_PREMIUM" && entitlementsFor(ROOTS, 9052925280)?.plan === "LIFETIME_PREMIUM");
check("no internal billing", OWNER_ENTITLEMENTS.internalBilling === "none" && OWNER_ENTITLEMENTS.expiresAt === null);
check("limits are unlimited at subscription layer", OWNER_ENTITLEMENTS.limits.communities === Infinity);
check("outsider gets nothing", entitlementsFor(ROOTS, 777) === null);

console.log("root protection");
check("owner cannot be removed by the other owner", !protectRoot(ROOTS, 9052925280, 8435391488, "remove").allowed);
check("owner cannot be suspended", !protectRoot(ROOTS, 8435391488, 9052925280, "suspend").allowed);
check("owner cannot be demoted", !protectRoot(ROOTS, 8435391488, 9052925280, "demote").allowed);
check("owner cannot have premium revoked", !protectRoot(ROOTS, 8435391488, 9052925280, "revoke").allowed);
check("root may grant entitlements to a root", protectRoot(ROOTS, 8435391488, 9052925280, "grant").allowed);
check("non-owner cannot manage anyone", !protectRoot(ROOTS, 555, 12345, "delegate").allowed);
check("invalid target refused", !protectRoot(ROOTS, 8435391488, 0, "delegate").allowed);
check("delegated target allowed", protectRoot(ROOTS, 8435391488, 4242, "delegate").allowed);

console.log("self action");
check("self role change refused", !forbidSelfAction(8435391488, 8435391488).allowed);
check("distinct target allowed", forbidSelfAction(8435391488, 4242).allowed);

console.log("roster");
const roster = ownerRoster(ROOTS);
check("roster keeps configured order", roster[0].userId === 8435391488 && roster[1].userId === 9052925280);
check("both marked permanent with full authority", roster.every((r) => r.permanent && r.authority === "FULL"));
check("phone numbers are not stored", roster.every((r) => r.phone === "not stored"));

console.log(`\n${pass} passed, ${fail} failed`);
if (fail > 0) process.exit(1);
