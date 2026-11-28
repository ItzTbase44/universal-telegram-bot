// Channel post monitoring.
//
// These handlers are registered but cannot fire while channel_post and
// edited_channel_post are absent from allowed_updates. That is a documented blocker, not
// a working feature: nothing here changes the webhook configuration.
//
// A failure is contained so a channel post can never break group handling.

import type { Composer, Context } from "grammy/web";
import type { BotDeps } from "../../types";
import { hasCaption, postTypeOf, textLengthOf } from "./capability";

async function handle(
  ctx: Context,
  deps: BotDeps,
  kind: "post" | "edited",
): Promise<void> {
  try {
    const message = ctx.channelPost ?? ctx.editedChannelPost;
    if (!message) return;
    if (ctx.chat?.type !== "channel") return;

    const channel = await deps.channels.get(ctx.chat.id);
    if (!channel || channel.status !== "active" || !channel.postMonitoring) return;

    // Two layers: the durable update claim already blocks a replayed update, and this
    // blocks the same post being recorded twice by a different update.
    if (await deps.channelPosts.alreadyRecorded(ctx.chat.id, message.message_id, kind)) return;

    await deps.channelPosts.record({
      chatId: ctx.chat.id,
      messageId: message.message_id,
      kind,
      postType: postTypeOf(message),
      hasCaption: hasCaption(message),
      textLength: textLengthOf(message),
    });
  } catch (error) {
    deps.log.warn("channel post handling failed", { error: String(error).slice(0, 160) });
  }
}

export function registerChannelMonitor(bot: Composer<Context>, deps: BotDeps): void {
  bot.on("channel_post", async (ctx, next) => {
    await handle(ctx, deps, "post");
    return next();
  });
  bot.on("edited_channel_post", async (ctx, next) => {
    await handle(ctx, deps, "edited");
    return next();
  });
}
