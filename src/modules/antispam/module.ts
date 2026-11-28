// Anti-spam and anti-flood, Phase 2.
//
// Cost discipline: the clean path costs one cached configuration read and nothing
// else. No Telegram call, no database write. Only a message that actually trips a rule
// pays for an exemption check and one audit row.
//
// Safety: detection and enforcement are separate. In this build nothing is deleted,
// muted, kicked or banned. "active" mode records that it would have acted; the action
// itself arrives with the moderation engine in Phase 4.

import type { Composer, Context } from "grammy/web";
import type { BotDeps } from "../../types";
import { isGroupType } from "../../lib/telegram";
import { isOwner } from "../../middleware/owner";
import { DetectionState, evaluate, strongest, type Finding } from "./detectors";
import { policyFromGroup } from "./policy";

/** Per-isolate state. Bounded, and never a source of truth for permissions. */
const detectionState = new DetectionState();
const staffCache = new Map<string, { staff: boolean; at: number }>();
const STAFF_TTL_MS = 300_000;

function cacheStaff(key: string, staff: boolean): void {
  staffCache.set(key, { staff, at: Date.now() });
  while (staffCache.size > 2000) {
    const oldest = staffCache.keys().next().value;
    if (oldest === undefined) break;
    staffCache.delete(oldest);
  }
}

/**
 * Owners are exempt from configuration, so they cost nothing to check.
 * Everyone else is verified with Telegram, cached briefly.
 * Returns null when the answer cannot be established: the caller then skips the
 * message rather than risk accusing an administrator.
 */
async function exemption(
  ctx: Context,
  deps: BotDeps,
  userId: number,
): Promise<boolean | null> {
  if (isOwner(deps, userId)) return true;
  const chatId = ctx.chat?.id;
  if (chatId === undefined) return null;

  const key = `${chatId}:${userId}`;
  const hit = staffCache.get(key);
  if (hit && Date.now() - hit.at < STAFF_TTL_MS) return hit.staff;

  try {
    const member = await ctx.api.getChatMember(chatId, userId);
    const staff = member.status === "administrator" || member.status === "creator";
    cacheStaff(key, staff);
    return staff;
  } catch {
    return null;
  }
}

export function registerAntiSpam(bot: Composer<Context>, deps: BotDeps): void {
  bot.on("message", async (ctx, next) => {
    try {
      if (!isGroupType(ctx.chat?.type)) return next();
      const message = ctx.message;
      if (!message || message.from?.is_bot) return next();

      const text = message.text ?? message.caption ?? "";
      if (text.length === 0 || text.startsWith("/")) return next();

      const group = await deps.groups.getGroup(ctx.chat!.id, "detect");
      if (!group || group.status !== "active" || group.antispamMode === "off") return next();

      const findings = evaluate(
        {
          chatId: ctx.chat!.id,
          userId: message.from!.id,
          messageId: message.message_id,
          text,
          mentionCount: 0,
          joinedAt: null,
          at: Date.now(),
        },
        policyFromGroup(group),
        detectionState,
      );

      if (findings.length === 0) return next();

      const exempt = await exemption(ctx, deps, message.from!.id);
      if (exempt !== false) {
        // true: staff, so exempt. null: unverifiable, so make no claim at all.
        return next();
      }

      const top = strongest(findings);
      if (!top) return next();

      await deps.spamEvents.record({
        chatId: ctx.chat!.id,
        userId: message.from!.id,
        updateId: ctx.update.update_id,
        messageId: message.message_id,
        rule: top.rule,
        mode: group.antispamMode,
        action: group.antispamMode === "active" ? "would_act" : "logged",
        score: top.score,
        messageLength: text.length,
        messageHash: hashPrefix(text),
        detail: top.detail,
        rules: findings.map((f: Finding) => f.rule),
      });
    } catch (error) {
      // A detector failure must never stop the bot or other modules.
      deps.log.warn("antispam detection failed", { error: String(error).slice(0, 160) });
    }
    return next();
  });
}

/** Short non-reversible fingerprint. The message text itself is never stored. */
function hashPrefix(text: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, "0");
}
