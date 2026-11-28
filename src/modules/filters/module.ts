// Content filter module, Phase 3.
//
// Cost discipline: a group with filtering switched off costs one cached config read and
// nothing else. A group with filtering on adds one cached rule read per five minutes.
// No message triggers an HTTP request, and only a message that trips a filter writes an
// audit row.
//
// Safety: detection only. Nothing is deleted, muted, kicked or banned.

import type { Composer, Context } from "grammy/web";
import type { BotDeps } from "../../types";
import { isExempt } from "../../lib/exemptions";
import { isGroupType } from "../../lib/telegram";
import type { GroupConfig } from "../../lib/groups";
import {
  dedupeFindings, evaluateContent, type FilterPolicy, type MediaKind,
} from "./engine";

type LooseMessage = Record<string, unknown>;

function mediaKind(message: LooseMessage): MediaKind {
  if (message.sticker !== undefined) return "sticker";
  if (message.animation !== undefined) return "animation";
  if (message.document !== undefined) return "document";
  if (message.photo !== undefined) return "photo";
  if (message.video !== undefined) return "video";
  if (message.contact !== undefined) return "contact";
  return "none";
}

function wasForwarded(message: LooseMessage): boolean {
  return (
    message.forward_origin !== undefined ||
    message.forward_from !== undefined ||
    message.forward_from_chat !== undefined ||
    message.forward_date !== undefined
  );
}

export function policyFromGroup(group: GroupConfig): FilterPolicy {
  return {
    filterMode: group.filterMode,
    linkPolicy: group.linkPolicy,
    blockInvites: group.blockInvites,
    blockContacts: group.blockContacts,
    blockForwards: group.blockForwards,
    maxLinks: group.maxLinks,
    blockStickers: group.blockStickers,
    blockGifs: group.blockGifs,
    blockDocuments: group.blockDocuments,
    blockPhotos: group.blockPhotos,
    blockVideos: group.blockVideos,
  };
}

function fingerprint(text: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, "0");
}

export function registerContentFilter(bot: Composer<Context>, deps: BotDeps): void {
  bot.on("message", async (ctx, next) => {
    try {
      if (!isGroupType(ctx.chat?.type)) return next();
      const message = ctx.message as unknown as LooseMessage | undefined;
      if (!message) return next();
      const from = message.from as { id: number; is_bot?: boolean } | undefined;
      if (!from || from.is_bot) return next();

      const text = typeof message.text === "string" ? message.text : typeof message.caption === "string" ? message.caption : "";
      const media = mediaKind(message);
      const hasContactCard = message.contact !== undefined;
      if (text.length === 0 && media === "none" && !hasContactCard) return next();

      const group = await deps.groups.getGroup(ctx.chat!.id, "detect");
      if (!group || group.status !== "active" || group.filterMode === "off") return next();

      const rules = await deps.filters.list(ctx.chat!.id);
      const findings = dedupeFindings(
        evaluateContent(
          { text, hasForward: wasForwarded(message), media, hasContactCard },
          policyFromGroup(group),
          rules,
        ),
      );
      if (findings.length === 0) return next();

      const exempt = await isExempt(ctx, deps, from.id);
      if (exempt !== false) return next();

      for (const finding of findings) {
        await deps.filterEvents.record({
          chatId: ctx.chat!.id,
          userId: from.id,
          updateId: ctx.update.update_id,
          messageId: typeof message.message_id === "number" ? message.message_id : 0,
          ruleKind: finding.ruleKind,
          ruleId: finding.ruleId,
          mode: group.filterMode,
          action: group.filterMode === "active" ? "would_act" : "logged",
          score: finding.score,
          messageLength: text.length,
          matchedHash: fingerprint(`${finding.ruleKind}:${finding.detail}`),
        });
      }
    } catch (error) {
      deps.log.warn("content filter failed", { error: String(error).slice(0, 160) });
    }
    return next();
  });
}
