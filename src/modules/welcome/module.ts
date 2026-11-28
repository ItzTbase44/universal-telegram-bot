// Welcome and goodbye, Phase 5.
//
// Both hooks fire on join and leave events only, never on ordinary messages, so the
// clean-message cost is unchanged. Every failure is contained: a broken template or a
// Telegram error is logged and never stops another module from running.

import type { Composer, Context } from "grammy/web";
import type { BotDeps } from "../../types";
import type { GroupConfig } from "../../lib/groups";
import { isGroupType } from "../../lib/telegram";
import { renderTemplate, type TemplateVariable } from "./template";

type Kind = "welcome" | "goodbye";

interface MemberLike {
  id: number;
  first_name?: string;
  last_name?: string;
  username?: string;
  is_bot?: boolean;
}

function templateFor(group: GroupConfig, kind: Kind): string {
  return kind === "welcome" ? group.welcomeText : group.goodbyeText;
}

function enabledFor(group: GroupConfig, kind: Kind): boolean {
  return kind === "welcome" ? group.welcomeEnabled : group.goodbyeEnabled;
}

/** Only fetches the member count when the template actually asks for it. */
async function buildValues(
  ctx: Context,
  deps: BotDeps,
  member: MemberLike,
  template: string,
): Promise<Partial<Record<TemplateVariable, string>>> {
  const values: Partial<Record<TemplateVariable, string>> = {
    first_name: member.first_name ?? "",
    last_name: member.last_name ?? "",
    username: member.username ?? "",
    user_id: String(member.id),
    chat_title: ctx.chat && "title" in ctx.chat ? String(ctx.chat.title ?? "") : "",
    member_count: "",
  };

  if (template.includes("{member_count}")) {
    try {
      const count = await ctx.api.getChatMemberCount(ctx.chat!.id);
      values.member_count = String(count);
    } catch {
      // Leave it empty rather than fail the whole welcome.
      deps.log.warn("member count unavailable", { chat_id: ctx.chat?.id });
    }
  }
  return values;
}

async function deliver(
  ctx: Context,
  deps: BotDeps,
  kind: Kind,
  member: MemberLike,
): Promise<void> {
  const chatId = ctx.chat!.id;
  const group = await deps.groups.getGroup(chatId, "detect");
  if (!group || group.status !== "active") return;

  if (!enabledFor(group, kind)) {
    await deps.welcomeEvents.record({
      chatId, userId: member.id, kind, status: "skipped", messageId: 0, error: "disabled",
    });
    return;
  }

  const template = templateFor(group, kind);
  const values = await buildValues(ctx, deps, member, template);
  const rendered = renderTemplate(template, values);

  if (!rendered.ok) {
    await deps.welcomeEvents.record({
      chatId, userId: member.id, kind, status: "failed", messageId: 0,
      error: rendered.error ?? "render failed",
    });
    deps.log.warn("welcome template rejected", { chat_id: chatId, kind, error: rendered.error });
    return;
  }

  const useButton = kind === "welcome" && group.welcomeRulesButton && group.rulesText.length > 0;
  const options: Record<string, unknown> = { parse_mode: "HTML" };
  if (useButton) {
    options.reply_markup = {
      inline_keyboard: [[{ text: "📜 Rules", callback_data: `w:rules:${chatId}` }]],
    };
  }

  try {
    const sent = await ctx.reply(rendered.text, options);
    await deps.welcomeEvents.record({
      chatId, userId: member.id, kind, status: "sent",
      messageId: sent.message_id, error: "",
    });
  } catch (error) {
    await deps.welcomeEvents.record({
      chatId, userId: member.id, kind, status: "failed", messageId: 0,
      error: String(error).slice(0, 120),
    });
    deps.log.warn("welcome delivery failed", { chat_id: chatId, kind });
  }
}

export function registerWelcome(bot: Composer<Context>, deps: BotDeps): void {
  bot.on("message:new_chat_members", async (ctx, next) => {
    try {
      if (!isGroupType(ctx.chat?.type)) return next();
      const joined = ctx.message?.new_chat_members ?? [];
      for (const member of joined) {
        if (member.is_bot) {
          await deps.welcomeEvents.record({
            chatId: ctx.chat!.id, userId: member.id, kind: "welcome",
            status: "skipped", messageId: 0, error: "member is a bot",
          });
          continue;
        }
        await deliver(ctx, deps, "welcome", member);
      }

      // Optional cleanup of the "X joined" service message. Best effort: a missing
      // permission must not turn a delivered welcome into a failure.
      const group = await deps.groups.getGroup(ctx.chat!.id, "detect");
      if (group?.welcomeEnabled && group.welcomeCleanup && ctx.message) {
        try {
          await ctx.api.deleteMessage(ctx.chat!.id, ctx.message.message_id);
        } catch {
          deps.log.warn("welcome cleanup skipped", { chat_id: ctx.chat!.id });
        }
      }
    } catch (error) {
      deps.log.warn("welcome hook failed", { error: String(error).slice(0, 160) });
    }
    return next();
  });

  bot.on("message:left_chat_member", async (ctx, next) => {
    try {
      if (!isGroupType(ctx.chat?.type)) return next();
      const member = ctx.message?.left_chat_member;
      if (!member) return next();
      if (member.is_bot) return next();
      await deliver(ctx, deps, "goodbye", member);
    } catch (error) {
      deps.log.warn("goodbye hook failed", { error: String(error).slice(0, 160) });
    }
    return next();
  });
}
