// NEXUS GUARD live integration.
//
// Membership transitions are recorded as evidence, and a join burst is assessed against the
// configured thresholds. Nothing is enforced here: this path creates an incident and tells the
// owners. Enforcement is a separate, journaled step that is not enabled.
import type { MiddlewareFn } from "grammy/web";
import type { BotDeps } from "../types";
import { classifyMembership, normalizeUpdate } from "../lib/events";
import { assessRaid, DEFAULT_RAID_THRESHOLDS } from "../modules/guard/raid";
import { decideShield } from "../modules/guard/shield";
import { contextLabel, shouldNotifyOwners } from "../lib/test-isolation";

/** One notification per community and level per 10 minutes, per isolate. */
const INCIDENT_COOLDOWN_MS = 10 * 60 * 1000;
const lastIncident = new Map<string, number>();

function membershipOf(record: Record<string, unknown> | undefined) {
  if (!record) return null;
  const next = record.new_chat_member as Record<string, unknown> | undefined;
  const prev = record.old_chat_member as Record<string, unknown> | undefined;
  const user = next?.user as Record<string, unknown> | undefined;
  const chat = record.chat as Record<string, unknown> | undefined;
  if (!next || !user || !chat) return null;
  const at = typeof next.date === "number" ? next.date * 1000 : Date.now();
  return {
    chatId: Number(chat.id),
    chatType: String(chat.type ?? ""),
    userId: Number(user.id),
    isBot: user.is_bot === true,
    oldStatus: String(prev?.status ?? ""),
    newStatus: String(next.status ?? ""),
    at,
  };
}

export function guardMembershipEvents(deps: BotDeps): MiddlewareFn {
  return async (ctx, next) => {
    const update = ctx.update as unknown as Record<string, unknown>;
    const raw = (update.chat_member ?? update.my_chat_member) as Record<string, unknown> | undefined;
    const membership = membershipOf(raw);
    if (!membership) return next();

    // Channels and private chats are not moderated by GUARD.
    if (membership.chatType !== "group" && membership.chatType !== "supergroup") return next();
    if (!Number.isFinite(membership.chatId)) return next();

    try {
      const mode = await deps.securityModes.get(membership.chatId);
      if (mode === "OFF") return next();

      const transition = classifyMembership(membership.oldStatus, membership.newStatus, membership.isBot);
      const recorded = await deps.membership.record({
        chatId: membership.chatId,
        userId: membership.userId,
        kind: transition.kind,
        at: membership.at,
      });

      if (!recorded) {
        deps.log.warn("membership evidence write failed", { chat: membership.chatId });
        return next();
      }
      if (!transition.isJoin) return next();

      const now = Date.now();
      const windowMs = DEFAULT_RAID_THRESHOLDS.windowSeconds * 1000;
      const evidence = await deps.membership.joinsSince(membership.chatId, now - windowMs);

      if (evidence.status === "unavailable") {
        // Missing evidence is not a safe community: say so, and take no decision from it.
        deps.log.warn("raid assessment skipped, evidence unavailable", { chat: membership.chatId });
        return next();
      }

      const raid = assessRaid(evidence.joins, now);
      if (raid.level === "none") return next();

      const shield = decideShield({ raid, spamHits: 0, floodHits: 0 });
      const key = `${membership.chatId}:${raid.level}`;
      const last = lastIncident.get(key) ?? 0;
      if (now - last < INCIDENT_COOLDOWN_MS) return next();
      lastIncident.set(key, now);

      await deps.systemEvents({
        kind: "system",
        actorId: null,
        chatId: membership.chatId,
        action: `guard.raid.${raid.level}`,
        outcome: "info",
        detail: `${raid.joinsInWindow} joins in ${DEFAULT_RAID_THRESHOLDS.windowSeconds}s, shield ${shield.mode}, ${contextLabel(membership.chatId)}`,
      }).catch(() => undefined);

      const notice =
        `🛡 <b>Raid ${raid.level.toUpperCase()}</b> in this community.\n` +
        `${raid.joinsInWindow} joins in ${DEFAULT_RAID_THRESHOLDS.windowSeconds}s (${raid.perMinute}/min).\n` +
        `Shield level: <b>${shield.mode}</b>. Nothing was enforced.\n` +
        "<i>Review with /guard. No member was restricted.</i>";
      // A synthetic probe must not wake the owners; its incident is still recorded above.
      if (shouldNotifyOwners(membership.chatId)) {
        for (const ownerId of deps.config.ownerIds) {
          await ctx.api.sendMessage(ownerId, notice, { parse_mode: "HTML" }).catch(() => undefined);
        }
      }

      deps.log.warn("raid incident recorded", { chat: membership.chatId, level: raid.level });
    } catch (error) {
      // A guard failure must never stop the update from being handled.
      deps.log.warn("guard event handling failed", { error: String(error).slice(0, 120) });
    }

    return next();
  };
}

/** Exported for tests: the normalizer is the contract every engine subscribes to. */
export { normalizeUpdate };
