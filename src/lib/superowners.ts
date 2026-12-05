// Permanent dual super owners.
//
// Two root identities, equal authority, lifetime entitlements, and protection against removal or
// demotion through ordinary Telegram controls. The ids come from the deployment environment, so
// they cannot be edited from inside the bot at all: changing them requires a secrets change and a
// redeploy, which is the "separately secured recovery procedure" the design calls for.
//
// Phone numbers are owner contact metadata. They are never used for authentication and never
// exposed: nothing in this module reads, stores or prints them.

export const LIFETIME_PLAN = "LIFETIME_PREMIUM" as const;

/**
 * The permanent pair, as specified by the owner. The deployment secret is the primary source;
 * these ids are the fallback so a missing env value can never silently strip root authority
 * (which would leave root protection inert). Changing them requires a code and secrets change.
 */
export const PERMANENT_ROOTS: readonly number[] = [8435391488, 9052925280];

/** Configured roots first, permanent pair always included. */
export function permanentRoots(configured: readonly number[]): number[] {
  const merged = new Set<number>();
  for (const id of configured) merged.add(Number(id));
  for (const id of PERMANENT_ROOTS) merged.add(id);
  return [...merged];
}

export type Entitlement = {
  plan: typeof LIFETIME_PLAN;
  premium: true;
  lifetime: true;
  internalBilling: "none";
  expiresAt: null;
  limits: {
    communities: number;
    forwardRules: number;
    automationRules: number;
    aiRequestsPerDay: number;
    files: number;
  };
};

/** Unlimited at the subscription layer. Real Telegram and provider limits still apply. */
export const OWNER_ENTITLEMENTS: Entitlement = {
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
    files: Number.POSITIVE_INFINITY,
  },
};

export function isSuperOwner(ownerIds: readonly number[], userId: number | null | undefined): boolean {
  if (userId == null) return false;
  return ownerIds.includes(Number(userId));
}

/** Every root identity gets the same entitlements: neither is subordinate. */
export function entitlementsFor(
  ownerIds: readonly number[],
  userId: number | null | undefined,
): Entitlement | null {
  return isSuperOwner(ownerIds, userId) ? OWNER_ENTITLEMENTS : null;
}

export type OwnerAction = "remove" | "suspend" | "demote" | "grant" | "revoke" | "delegate";

export interface ProtectionVerdict {
  allowed: boolean;
  reason: string;
}

/**
 * Root identities are immutable from inside the bot. This holds even when the actor is the other
 * super owner: equal authority means equal inability to remove each other.
 */
export function protectRoot(
  ownerIds: readonly number[],
  actorId: number | null | undefined,
  targetId: number | null | undefined,
  action: OwnerAction,
): ProtectionVerdict {
  if (!isSuperOwner(ownerIds, actorId)) {
    return { allowed: false, reason: "only a permanent super owner may do this" };
  }
  const target = targetId == null ? null : Number(targetId);
  if (target != null && isSuperOwner(ownerIds, target)) {
    if (action === "remove" || action === "suspend" || action === "demote" || action === "revoke") {
      return {
        allowed: false,
        reason: "permanent super owners cannot be removed, suspended, demoted or revoked from inside the bot",
      };
    }
    return { allowed: true, reason: "root identity may hold entitlements" };
  }
  if (target == null || !Number.isFinite(target) || target <= 0) {
    return { allowed: false, reason: "a valid Telegram user id is required" };
  }
  return { allowed: true, reason: "delegated target" };
}

/** Self-promotion guard: nobody may raise their own role or grant themselves premium. */
export function forbidSelfAction(
  actorId: number | null | undefined,
  targetId: number | null | undefined,
): ProtectionVerdict {
  if (actorId != null && targetId != null && Number(actorId) === Number(targetId)) {
    return { allowed: false, reason: "you cannot change your own role or entitlement" };
  }
  return { allowed: true, reason: "distinct target" };
}

export interface OwnerView {
  userId: number;
  permanent: boolean;
  authority: "FULL";
  plan: typeof LIFETIME_PLAN;
  phone: "not stored";
}

/** The roster the owner console shows. Ids only, in configured order, both permanent. */
export function ownerRoster(ownerIds: readonly number[]): OwnerView[] {
  return ownerIds.map((userId) => ({
    userId: Number(userId),
    permanent: true,
    authority: "FULL" as const,
    plan: LIFETIME_PLAN,
    phone: "not stored" as const,
  }));
}
