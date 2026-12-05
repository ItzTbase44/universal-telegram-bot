// NEXUS STUDIO — compose, preview, confirm, publish, journal, history.
//
// A post is published only after an explicit confirm tap, and the Telegram call is wrapped in
// the Action Journal so an uncertain outcome is recorded as UNCERTAIN and never retried here.
import type { Composer, Context } from "grammy/web";
import type { BotDeps } from "../types";
import { newActionRef } from "../lib/journal";
import { denyIfNotOwner, escapeHtml } from "../ui/guard";
import type { StudioPost } from "../lib/studio";
import { StudioRepository } from "../lib/studio";
import { can } from "../lib/rbac";
import { parsePlatformRole } from "../lib/rbac";

const STUDIO_STATE = "studio:compose";

function preview(post: StudioPost, destTitle: string): string {
  const body = post.body.length > 900 ? `${post.body.slice(0, 900)}…` : post.body;
  return [
    "🎬 <b>STUDIO PREVIEW</b>",
    "",
    `<b>Destination</b> ${escapeHtml(destTitle)}`,
    `<b>Characters</b> ${post.body.length}`,
    "",
    "──────────",
    escapeHtml(body),
    "──────────",
    "",
    "<i>Nothing has been published yet.</i>",
  ].join("\n");
}

/** Every supported post medium maps to its own Bot API method. */
const MEDIA_SENDERS = {
  photo: "sendPhoto",
  video: "sendVideo",
  document: "sendDocument",
  audio: "sendAudio",
  animation: "sendAnimation",
} as const;

type MediaKind = keyof typeof MEDIA_SENDERS;

export function registerStudioCommands(bot: Composer<Context>, deps: BotDeps): void {
  const studio = (): StudioRepository | null => {
    const client = deps.studio;
    return client ? new StudioRepository(client) : null;
  };

  // A permanent Super Owner keeps full access even if their stored role row is missing or stale:
  // protected ownership must not depend on a database read succeeding.
  async function allowed(deps: BotDeps, userId: number): Promise<boolean> {
    if (deps.config.ownerIds.includes(userId)) return true;
    const profile = await deps.users.get(userId);
    const role = parsePlatformRole(profile?.role);
    return can(role, "studio.publish");
  }

  bot.command("studio", async (ctx) => {
    if (await denyIfNotOwner(deps, ctx, "/studio")) return;
    if (ctx.chat?.type !== "private") {
      await ctx.reply("🎬 Studio is a private-chat tool. Open a direct chat with me.");
      return;
    }
    if (!(await allowed(deps, ctx.from!.id))) {
      await ctx.reply("⛔ Studio needs a content or platform administrator role.");
      return;
    }
    const channels = await deps.channels.list(10).catch(() => []);
    const lines = [
      "🎬 <b>NEXUS STUDIO</b>",
      "",
      channels.length > 0
        ? `<b>Destinations</b> ${channels.length} registered channel(s)`
        : "<b>No registered channel yet</b> — add me as an administrator in a channel, then use /channel to register it.",
      "",
      "Compose a post, preview it, then confirm to publish.",
    ];
    await ctx.reply(lines.join("\n"), {
      parse_mode: "HTML",
      reply_markup: {
        inline_keyboard: [
          [{ text: "✍️ New post", callback_data: "st:n" }],
          [{ text: "🕓 History", callback_data: "st:h" }],
        ],
      },
    }).catch(() => undefined);
  });

  bot.callbackQuery("st:n", async (ctx) => {
    const userId = ctx.from.id;
    if (!(await allowed(deps, userId))) return ctx.answerCallbackQuery({ text: "Not authorized", show_alert: true }).catch(() => undefined);
    const channels = await deps.channels.list(10).catch(() => []);
    if (channels.length === 0) {
      await ctx.answerCallbackQuery().catch(() => undefined);
      await ctx.editMessageText("🎬 <b>No destination</b>\n\nRegister a channel first: add me to a channel as an administrator, then /channel.", { parse_mode: "HTML" }).catch(() => undefined);
      return;
    }
    await ctx.answerCallbackQuery().catch(() => undefined);
    await deps.users.setState(userId, STUDIO_STATE);
    await ctx.editMessageText(
      [
        "✍️ <b>Compose</b>",
        "",
        "Send me the post text now. Your next message becomes the draft.",
        "",
        "<i>Send /cancel to stop. Nothing is published until you confirm.</i>",
      ].join("\n"),
      { parse_mode: "HTML" },
    ).catch(() => undefined);
  });

  // The draft capture runs only for a user in the studio compose state.
  // A post may be a photo, video, document, audio clip or animation. Only the Telegram file
  // reference is stored, never the bytes, so nothing large lands in the database.
  bot.on(["message:photo", "message:video", "message:document", "message:audio", "message:animation"], async (ctx, next) => {
    const userId = ctx.from?.id;
    if (!userId || ctx.chat?.type !== "private") return next();
    const profile = await deps.users.get(userId);
    if (profile?.state !== STUDIO_STATE) return next();
    if (!(await allowed(deps, userId))) return next();
    const message = ctx.message as unknown as {
      photo?: Array<{ file_id: string }>;
      video?: { file_id: string };
      document?: { file_id: string };
      audio?: { file_id: string };
      animation?: { file_id: string };
      caption?: string;
    };
    const kind: MediaKind | null = message.photo ? "photo"
      : message.video ? "video"
        : message.document ? "document"
          : message.audio ? "audio"
            : message.animation ? "animation" : null;
    if (!kind) return next();
    const fileId = kind === "photo"
      ? message.photo!.at(-1)?.file_id ?? ""
      : (message as unknown as Record<string, { file_id: string } | undefined>)[kind]?.file_id ?? "";
    if (fileId === "") return next();
    const channels = await deps.channels.list(10).catch(() => []);
    const dest = channels[0];
    if (!dest) {
      await deps.users.clearState(userId);
      await ctx.reply("🎬 No registered channel to publish into.");
      return;
    }
    const store = deps.studio ? new StudioRepository(deps.studio) : null;
    const created = store
      ? await store.createDraft({
        actorId: userId,
        body: (message.caption ?? "").slice(0, 4096),
        destChatId: Number(dest.id),
        title: kind,
        mediaKind: kind,
        fileId,
      })
      : null;
    await deps.users.clearState(userId);
    if (!created) {
      await ctx.reply("🎬 Could not save that draft. Nothing was published.");
      return;
    }
    const verified = await store!.get(created.id);
    if (!verified) {
      await ctx.reply("🎬 Draft saved but not readable back. Check /studio before publishing.");
      return;
    }
    await ctx.reply(
      [
        `🎬 <b>${kind} draft saved</b>`,
        "",
        `Caption: ${escapeHtml(verified.body.trim().slice(0, 200) || "(none)")}`,
        `Destination: <code>${verified.destChatId}</code>`,
        "",
        "<i>Nothing is published until you confirm.</i>",
      ].join("\n"),
      {
        parse_mode: "HTML",
        reply_markup: {
          inline_keyboard: [
            [{ text: "👁 Preview & publish", callback_data: `st:p:${verified.id}` }],
            [{ text: "✖️ Discard", callback_data: `st:d:${verified.id}` }],
          ],
        },
      },
    ).catch(() => undefined);
  });

  bot.on("message:text", async (ctx, next) => {
    const userId = ctx.from?.id;
    if (!userId || ctx.chat?.type !== "private") return next();
    const text = ctx.message.text ?? "";
    if (text.startsWith("/")) return next();
    const profile = await deps.users.get(userId);
    if (profile?.state !== STUDIO_STATE) return next();
    if (!(await allowed(deps, userId))) return next();

    const channels = await deps.channels.list(10).catch(() => []);
    const dest = channels[0];
    if (!dest) {
      await deps.users.clearState(userId);
      await ctx.reply("🎬 No registered channel to publish into.");
      return;
    }
    const repo = studio();
    if (!repo) {
      await ctx.reply("🎬 Studio storage is unavailable.");
      return;
    }
    const draft = await repo.createDraft({ actorId: userId, body: text, destChatId: dest.chatId });
    if (!draft) {
      await ctx.reply("🎬 Could not save the draft.");
      return;
    }
    await deps.users.clearState(userId);
    await ctx.reply(preview(draft, dest.title || String(dest.chatId)), {
      parse_mode: "HTML",
      reply_markup: {
        inline_keyboard: [
          [{ text: "✅ Publish", callback_data: `st:p:${draft.id}` }],
          [{ text: "✖️ Discard", callback_data: `st:d:${draft.id}` }],
        ],
      },
    }).catch(() => undefined);
  });

  bot.callbackQuery(/^st:d:([a-z0-9]+)$/, async (ctx) => {
    const userId = ctx.from.id;
    if (!(await allowed(deps, userId))) return ctx.answerCallbackQuery({ text: "Not authorized", show_alert: true }).catch(() => undefined);
    const repo = studio();
    if (repo) await repo.setStatus(ctx.match[1]!, "FAILED", { error: "discarded by author" });
    await ctx.answerCallbackQuery({ text: "Discarded" }).catch(() => undefined);
    await ctx.editMessageText("🎬 Draft discarded. Nothing was published.").catch(() => undefined);
  });

  bot.callbackQuery(/^st:p:([a-z0-9]+)$/, async (ctx) => {
    const userId = ctx.from.id;
    if (!(await allowed(deps, userId))) return ctx.answerCallbackQuery({ text: "Not authorized", show_alert: true }).catch(() => undefined);
    const repo = studio();
    if (!repo) return ctx.answerCallbackQuery({ text: "Storage unavailable", show_alert: true }).catch(() => undefined);
    const post = await repo.get(ctx.match[1]!);
    if (!post) return ctx.answerCallbackQuery({ text: "Draft not found", show_alert: true }).catch(() => undefined);
    if (post.status !== "DRAFT") {
      await ctx.answerCallbackQuery({ text: `Already ${post.status}`, show_alert: true }).catch(() => undefined);
      return;
    }
    if (post.actorId !== userId) return ctx.answerCallbackQuery({ text: "Not your draft", show_alert: true }).catch(() => undefined);

    await ctx.answerCallbackQuery().catch(() => undefined);
    await ctx.editMessageText("🎬 Publishing…").catch(() => undefined);
    await repo.setStatus(post.id, "PUBLISHING");

    const outcome = await deps.journal.run(
      {
        actionRef: newActionRef("s"),
        updateId: Number(ctx.update.update_id ?? 0),
        actorId: userId,
        chatId: post.destChatId,
        engine: "studio",
        actionType: "studio.publish",
        args: { postId: post.id, destChatId: post.destChatId, characters: post.body.length },
        risk: "irreversible",
        authStatus: "content_admin",
        idempotencyKey: `studio:${post.id}`,
      },
      async () => {
        const kind = (post.mediaKind ?? "text") as MediaKind | "text";
        const caption = post.body.trim().slice(0, 1024);
        const sent = kind === "photo" && post.fileId
          ? await ctx.api.sendPhoto(post.destChatId, post.fileId, { caption })
          : kind === "video" && post.fileId
            ? await ctx.api.sendVideo(post.destChatId, post.fileId, { caption })
            : kind === "document" && post.fileId
              ? await ctx.api.sendDocument(post.destChatId, post.fileId, { caption })
              : kind === "audio" && post.fileId
                ? await ctx.api.sendAudio(post.destChatId, post.fileId, { caption })
                : kind === "animation" && post.fileId
                  ? await ctx.api.sendAnimation(post.destChatId, post.fileId, { caption })
                  : await ctx.api.sendMessage(post.destChatId, post.body);
        return { messageId: sent.message_id };
      },
    );

    if (outcome.ok) {
      await repo.setStatus(post.id, "PUBLISHED", { telegramMessageId: outcome.value.messageId });
      await ctx.editMessageText(
        `✅ <b>Published</b>\n\nMessage id <code>${outcome.value.messageId}</code> in <code>${post.destChatId}</code>.`,
        { parse_mode: "HTML" },
      ).catch(() => undefined);
      return;
    }
    const uncertain = outcome.state === "UNCERTAIN";
    await repo.setStatus(post.id, uncertain ? "UNCERTAIN" : "FAILED", { error: outcome.error });
    await ctx.editMessageText(
      uncertain
        ? "⚠️ <b>Uncertain</b>\n\nThe delivery result is unknown. It is recorded and will not be retried automatically."
        : `⛔ <b>Not published</b>\n\n${escapeHtml(outcome.error)}`,
      { parse_mode: "HTML" },
    ).catch(() => undefined);
  });

  bot.callbackQuery("st:h", async (ctx) => {
    const userId = ctx.from.id;
    if (!(await allowed(deps, userId))) return ctx.answerCallbackQuery({ text: "Not authorized", show_alert: true }).catch(() => undefined);
    const repo = studio();
    const posts = repo ? await repo.recent(userId, 8) : [];
    await ctx.answerCallbackQuery().catch(() => undefined);
    const lines = ["🕓 <b>PUBLISHING HISTORY</b>", ""];
    if (posts.length === 0) {
      lines.push("<i>No posts composed yet.</i>");
    } else {
      for (const post of posts) {
        const when = post.createdAt ? new Date(post.createdAt).toISOString().slice(0, 16).replace("T", " ") : "—";
        const id = post.telegramMessageId ? ` · msg ${post.telegramMessageId}` : "";
        lines.push(`<b>${post.status}</b> · ${when}${id}\n<i>${escapeHtml(post.body.slice(0, 70))}</i>`);
      }
    }
    lines.push("", "<i>Times are UTC.</i>");
    await ctx.editMessageText(lines.join("\n"), { parse_mode: "HTML" }).catch(() => undefined);
  });

}
