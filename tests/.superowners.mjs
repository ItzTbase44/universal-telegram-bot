// src/lib/superowners.ts
var LIFETIME_PLAN = "LIFETIME_PREMIUM";
var PERMANENT_ROOTS = [8435391488, 9052925280];
function permanentRoots(configured) {
  const merged = /* @__PURE__ */ new Set();
  for (const id of configured) merged.add(Number(id));
  for (const id of PERMANENT_ROOTS) merged.add(id);
  return [...merged];
}
var OWNER_ENTITLEMENTS = {
  plan: LIFETIME_PLAN,
  premium: true,
  lifetime: true,
  internalBilling: "none",
  expiresAt: null,
  limits: {
    communities: Number.POSITIVE_INFINITY,
    forwardRules: Number.POSITIVE_INFINITY,
    automationRules: Number.POSITIVE_INFINITY,
    aiRequestsPerDay: Number.POSITIVE_INFINITY,
    files: Number.POSITIVE_INFINITY
  }
};
function isSuperOwner(ownerIds, userId) {
  if (userId == null) return false;
  return ownerIds.includes(Number(userId));
}
function entitlementsFor(ownerIds, userId) {
  return isSuperOwner(ownerIds, userId) ? OWNER_ENTITLEMENTS : null;
}
function protectRoot(ownerIds, actorId, targetId, action) {
  if (!isSuperOwner(ownerIds, actorId)) {
    return { allowed: false, reason: "only a permanent super owner may do this" };
  }
  const target = targetId == null ? null : Number(targetId);
  if (target != null && isSuperOwner(ownerIds, target)) {
    if (action === "remove" || action === "suspend" || action === "demote" || action === "revoke") {
      return {
        allowed: false,
        reason: "permanent super owners cannot be removed, suspended, demoted or revoked from inside the bot"
      };
    }
    return { allowed: true, reason: "root identity may hold entitlements" };
  }
  if (target == null || !Number.isFinite(target) || target <= 0) {
    return { allowed: false, reason: "a valid Telegram user id is required" };
  }
  return { allowed: true, reason: "delegated target" };
}
function forbidSelfAction(actorId, targetId) {
  if (actorId != null && targetId != null && Number(actorId) === Number(targetId)) {
    return { allowed: false, reason: "you cannot change your own role or entitlement" };
  }
  return { allowed: true, reason: "distinct target" };
}
function ownerRoster(ownerIds) {
  return ownerIds.map((userId) => ({
    userId: Number(userId),
    permanent: true,
    authority: "FULL",
    plan: LIFETIME_PLAN,
    phone: "not stored"
  }));
}
export {
  LIFETIME_PLAN,
  OWNER_ENTITLEMENTS,
  PERMANENT_ROOTS,
  entitlementsFor,
  forbidSelfAction,
  isSuperOwner,
  ownerRoster,
  permanentRoots,
  protectRoot
};
