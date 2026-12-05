// NEXUS VAULT — Telegram file manager.
//
// Files are stored as Telegram references scoped to the chat they were added in. Retrieval asks
// Telegram to resend the reference and reports a failure honestly, because a file_id is not a
// permanent guarantee. Deletion is soft and always confirmed.
import type { Composer, Context } from "grammy/web";
import type { BotDeps } from "../types";
import { escapeHtml } from "../ui/guard";
import { can, parsePlatformRole } from "../lib/rbac";
import {
  VaultRepository, humanSize, isCategory, type VaultCategory, type VaultFile,
} from "../lib/vault";

const ADD_STATE = "vault:add";
const SEARCH_STATE = "vault:search";
const RENAME_PREFIX = "vault:rename:";

const CATEGORY_LABEL: Record<VaultCategory, string> = {
  images: "🖼 Images",
  videos: "🎬 Videos",
  documents: "📄 Documents",
  audio: "🎵 Audio",
  other: "📦 Other",
};

export function registerVaultCommands(bot: Composer<Context>, deps: BotDeps): void {
  const repo = (): VaultRepository | null => (deps.vault ? new VaultRepository(deps.vault) : null);

  async function isManager(userId: number): Promise<boolean> {
    const profile = await deps.users.get(userId);
    return can(parsePlatformRole(profile?.role), "vault.manage");
  }

  function fileLine(file: VaultFile): string {
    return `${CATEGORY_LABEL[file.category]} · <b>${escapeHtml(file.name)}</b>\n<code>${file.id}</code> · ${humanSize(file.size)}${file.tags ? ` · 🏷 ${escapeHtml(file.tags)}` : ""}`;
  }

  function fileButtons(files: VaultFile[]): Array<Array<{ text: string; callback_data: string }>> {
    return files.slice(0, 6).map((file) => [
      { text: `📤 ${file.name.slice(0, 26)}`, callback_data: `v:g:${file.id}` },
      { text: "🗑", callback_data: `v:d:${file.id}` },
    ]);
  }

  async function tenantIdOf(ctx: { chat?: { id: number } }): Promise<number | null> {
    return ctx.chat?.id ?? null;
  }

  bot.command("vault", async (ctx) => {
    const tenant = await tenantIdOf(ctx);
    if (!tenant) return;
    const store = repo();
    const count = store ? await store.count(tenant) : { value: 0, exact: false };
    const lines = [
      "🔐 <b>NEXUS VAULT</b>",
      "",
      count.exact
        ? `<b>Files here</b> ${count.value}`
        : `<b>Files here</b> ${count.value}+ <i>(listing capped)</i>`,
      "",
      "<i>Files are Telegram references. Retrieval depends on Telegram still honouring them.</i>",
    ];
    await ctx.reply(lines.join("\n"), {
      parse_mode: "HTML",
      reply_markup: {
        inline_keyboard: [
          [{ text: "➕ Add file", callback_data: "v:a" }],
          [{ text: "📂 Recent", callback_data: "v:l" }, { text: "🔍 Search", callback_data: "v:s" }],
          [
            { text: "🖼 Images", callback_data: "v:c:images" },
            { text: "📄 Docs", callback_data: "v:c:documents" },
          ],
        ],
      },
    }).catch(() => undefined);
  });

  bot.callbackQuery("v:a", async (ctx) => {
    await ctx.answerCallbackQuery().catch(() => undefined);
    await deps.users.setState(ctx.from.id, ADD_STATE);
    await ctx.editMessageText(
      "🔐 <b>Add to vault</b>\n\nSend me a document, photo, video or audio file now.\n\n<i>/cancel to stop.</i>",
      { parse_mode: "HTML" },
    ).catch(() => undefined);
  });

  // Media capture for the add state, and registration of the Telegram reference.
  bot.on(["message:document", "message:photo", "message:video", "message:audio", "message:voice"], async (ctx, next) => {
    const userId = ctx.from?.id;
    const chatId = ctx.chat?.id;
    if (!userId || !chatId) return next();
    const profile = await deps.users.get(userId);
    if (profile?.state !== ADD_STATE) return next();
    const message = ctx.message;
    const document = message.document;
    const photo = message.photo?.[message.photo.length - 1];
    const video = message.video;
    const audio = message.audio ?? message.voice;
    const picked = document ?? photo ?? video ?? audio;
    if (!picked) {
      await ctx.reply("🔐 That message has no file I can store.");
      return;
    }
    const category: VaultCategory = document
      ? "documents"
      : photo
        ? "images"
        : video
          ? "videos"
          : "audio";
    const name =
      document?.file_name ??
      message.caption?.slice(0, 60) ??
      `${category.slice(0, -1)}-${String(picked.file_id).slice(-6)}`;
    const store = repo();
    if (!store) {
      await ctx.reply("🔐 Vault storage is unavailable.");
      return;
    }
    const duplicate = await store.findDuplicate(chatId, picked.file_unique_id);
    if (duplicate) {
      await deps.users.clearState(userId);
      await ctx.reply(`🔐 Already in the vault as <b>${escapeHtml(duplicate.name)}</b> (<code>${duplicate.id}</code>).`, { parse_mode: "HTML" });
      return;
    }
    const registered = await store.register({
      tenantChatId: chatId,
      ownerUserId: userId,
      fileId: picked.file_id,
      fileUniqueId: picked.file_unique_id,
      name,
      category,
      size: "file_size" in picked ? Number(picked.file_size ?? 0) : 0,
      mime: "mime_type" in picked ? String(picked.mime_type ?? "") : "",
    });
    await deps.users.clearState(userId);
    if (!registered) {
      await ctx.reply("🔐 Could not register the file. Nothing was stored.");
      return;
    }
    await ctx.reply(`✅ Stored <b>${escapeHtml(registered.name)}</b> as ${CATEGORY_LABEL[registered.category]} (<code>${registered.id}</code>).`, { parse_mode: "HTML" }).catch(() => undefined);
  });

  bot.callbackQuery("v:l", async (ctx) => {
    const tenant = ctx.chat?.id ?? ctx.callbackQuery.message?.chat.id;
    if (!tenant) return;
    const store = repo();
    const files = store ? await store.list(tenant, 6) : [];
    await ctx.answerCallbackQuery().catch(() => undefined);
    const lines = ["📂 <b>RECENT FILES</b>", ""];
    if (files.length === 0) lines.push("<i>Nothing stored in this chat yet.</i>");
    for (const file of files) lines.push(fileLine(file), "");
    await ctx.editMessageText(lines.join("\n"), {
      parse_mode: "HTML",
      reply_markup: { inline_keyboard: [...fileButtons(files), [{ text: "➕ Add file", callback_data: "v:a" }]] },
    }).catch(() => undefined);
  });

  bot.callbackQuery(/^v:c:(images|videos|documents|audio|other)$/, async (ctx) => {
    const tenant = ctx.chat?.id ?? ctx.callbackQuery.message?.chat.id;
    if (!tenant) return;
    const category = isCategory(ctx.match[1]) ? ctx.match[1] : "other";
    const store = repo();
    const files = store ? await store.search(tenant, "", category, 6) : [];
    await ctx.answerCallbackQuery().catch(() => undefined);
    const lines = [`${CATEGORY_LABEL[category]} <b>${category.toUpperCase()}</b>`, ""];
    if (files.length === 0) lines.push("<i>Nothing in this category.</i>");
    for (const file of files) lines.push(fileLine(file), "");
    await ctx.editMessageText(lines.join("\n"), {
      parse_mode: "HTML",
      reply_markup: { inline_keyboard: [...fileButtons(files), [{ text: "⬅️ Back", callback_data: "v:l" }]] },
    }).catch(() => undefined);
  });

  bot.callbackQuery("v:s", async (ctx) => {
    await ctx.answerCallbackQuery().catch(() => undefined);
    await deps.users.setState(ctx.from.id, SEARCH_STATE);
    await ctx.editMessageText("🔍 <b>Search</b>\n\nSend a word from the file name or its tags. /cancel to stop.", { parse_mode: "HTML" }).catch(() => undefined);
  });

  bot.on("message:text", async (ctx, next) => {
    const userId = ctx.from?.id;
    const tenant = ctx.chat?.id;
    if (!userId || !tenant) return next();
    const text = ctx.message.text ?? "";
    if (text.startsWith("/")) return next();
    const profile = await deps.users.get(userId);
    const state = profile?.state ?? "";
    if (state === SEARCH_STATE) {
      const store = repo();
      const files = store ? await store.search(tenant, text, undefined, 6) : [];
      await deps.users.clearState(userId);
      const lines = [`🔍 <b>Results for "${escapeHtml(text.slice(0, 40))}"</b>`, ""];
      if (files.length === 0) lines.push("<i>No match in this chat's vault.</i>");
      for (const file of files) lines.push(fileLine(file), "");
      await ctx.reply(lines.join("\n"), {
        parse_mode: "HTML",
        reply_markup: { inline_keyboard: fileButtons(files) },
      }).catch(() => undefined);
      return;
    }
    if (state.startsWith(RENAME_PREFIX)) {
      const id = state.slice(RENAME_PREFIX.length);
      const store = repo();
      const file = store ? await store.get(id) : null;
      if (!file || file.tenantChatId !== tenant) {
        await deps.users.clearState(userId);
        await ctx.reply("🔐 That file is not in this vault.");
        return;
      }
      if (file.ownerUserId !== userId && !(await isManager(userId))) {
        await deps.users.clearState(userId);
        await ctx.reply("⛔ You cannot rename that file.");
        return;
      }
      const renamed = store ? await store.rename(id, text) : false;
      await deps.users.clearState(userId);
      await ctx.reply(renamed ? `✅ Renamed to <b>${escapeHtml(text.slice(0, 60))}</b>.` : "🔐 Rename not saved.", { parse_mode: "HTML" }).catch(() => undefined);
      return;
    }
    return next();
  });

  bot.callbackQuery(/^v:g:([a-z0-9]+)$/, async (ctx) => {
    const tenant = ctx.chat?.id ?? ctx.callbackQuery.message?.chat.id;
    const store = repo();
    const file = store ? await store.get(ctx.match[1]!) : null;
    if (!file || !tenant || file.tenantChatId !== tenant) {
      return ctx.answerCallbackQuery({ text: "File not in this vault", show_alert: true }).catch(() => undefined);
    }
    if (file.status !== "ACTIVE") return ctx.answerCallbackQuery({ text: "File was deleted", show_alert: true }).catch(() => undefined);
    await ctx.answerCallbackQuery({ text: "Sending…" }).catch(() => undefined);
    try {
      if (file.category === "images") await ctx.api.sendPhoto(tenant, file.fileId, { caption: file.name });
      else if (file.category === "videos") await ctx.api.sendVideo(tenant, file.fileId, { caption: file.name });
      else if (file.category === "audio") await ctx.api.sendAudio(tenant, file.fileId, { caption: file.name });
      else await ctx.api.sendDocument(tenant, file.fileId, { caption: file.name });
    } catch {
      await ctx.reply("🔐 Telegram refused that file reference. It may have expired; re-upload the file to refresh it.").catch(() => undefined);
    }
  });

  bot.callbackQuery(/^v:d:([a-z0-9]+)$/, async (ctx) => {
    const tenant = ctx.chat?.id ?? ctx.callbackQuery.message?.chat.id;
    const store = repo();
    const file = store ? await store.get(ctx.match[1]!) : null;
    if (!file || !tenant || file.tenantChatId !== tenant) {
      return ctx.answerCallbackQuery({ text: "File not in this vault", show_alert: true }).catch(() => undefined);
    }
    if (file.ownerUserId !== ctx.from.id && !(await isManager(ctx.from.id))) {
      return ctx.answerCallbackQuery({ text: "Only the uploader or a vault manager can delete", show_alert: true }).catch(() => undefined);
    }
    await ctx.answerCallbackQuery().catch(() => undefined);
    await ctx.editMessageText(
      `🗑 <b>Delete ${escapeHtml(file.name)}?</b>\n\nThe record is soft-deleted and stops appearing in the vault.`,
      {
        parse_mode: "HTML",
        reply_markup: {
          inline_keyboard: [
            [{ text: "🗑 Confirm delete", callback_data: `v:dc:${file.id}` }],
            [{ text: "⬅️ Cancel", callback_data: "v:l" }],
          ],
        },
      },
    ).catch(() => undefined);
  });

  bot.callbackQuery(/^v:dc:([a-z0-9]+)$/, async (ctx) => {
    const store = repo();
    const file = store ? await store.get(ctx.match[1]!) : null;
    if (!file) return ctx.answerCallbackQuery({ text: "File not found", show_alert: true }).catch(() => undefined);
    if (file.ownerUserId !== ctx.from.id && !(await isManager(ctx.from.id))) {
      return ctx.answerCallbackQuery({ text: "Not authorized", show_alert: true }).catch(() => undefined);
    }
    const removed = store ? await store.remove(file.id) : false;
    await ctx.answerCallbackQuery({ text: removed ? "Deleted" : "Not deleted" }).catch(() => undefined);
    await ctx.editMessageText(
      removed ? `🗑 Deleted <b>${escapeHtml(file.name)}</b>.` : "🔐 Deletion failed; the file is unchanged.",
      { parse_mode: "HTML" },
    ).catch(() => undefined);
  });

  bot.callbackQuery(/^v:n:([a-z0-9]+)$/, async (ctx) => {
    const store = repo();
    const file = store ? await store.get(ctx.match[1]!) : null;
    if (!file) return ctx.answerCallbackQuery({ text: "File not found", show_alert: true }).catch(() => undefined);
    await ctx.answerCallbackQuery().catch(() => undefined);
    await deps.users.setState(ctx.from.id, `${RENAME_PREFIX}${file.id}`);
    await ctx.editMessageText("✏️ Send the new name. /cancel to stop.", { parse_mode: "HTML" }).catch(() => undefined);
  });

  bot.command("cancel", async (ctx) => {
    const userId = ctx.from?.id;
    if (!userId) return;
    const profile = await deps.users.get(userId);
    if (!profile?.state) return;
    await deps.users.clearState(userId);
    await ctx.reply("Cancelled.");
  });
}
