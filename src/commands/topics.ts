// Forum topic manager.
//
// Every write re-reads the bot's own rights, because a stored permission is a memory, not a
// fact. Deleting a topic is irreversible, so it goes through the journal and needs the word
// "confirm" typed out.

import type { Composer, Context } from "grammy/web";
import type { BotDeps } from "../types";
import { escapeHtml, denyIfNotGroupStaff } from "../ui/guard";
import { canManageTopics, topicRemediation, topicSupport } from "../lib/topics";
import { newActionRef } from "../lib/journal";

export function registerTopicCommands(bot: Composer<Context>, deps: BotDeps): void {
  async function botTopicsRight(ctx: Context, chatId: number): Promise<{ ok: boolean; reason: string }> {
    try {
      const member = await ctx.api.getChatMember(chatId, ctx.me.id);
      const status = String((member as { status?: string }).status ?? "");
      if (status === "creator") return { ok: true, reason: "" };
      if (status !== "administrator") {
        return { ok: false, reason: "The bot is not an administrator here, so it cannot manage topics." };
      }
      const allowed = (member as { can_manage_topics?: boolean }).can_manage_topics === true;
      return allowed
        ? { ok: true, reason: "" }
        : { ok: false, reason: "The bot needs the Manage topics right. Add it in group settings." };
    } catch {
      return { ok: false, reason: "The bot's rights could not be read, so nothing was changed." };
    }
  }

  bot.command("topics", async (ctx) => {
    if (await denyIfNotGroupStaff(deps, ctx, "/topics")) return;
    const chat = ctx.chat!;
    const isForum = (chat as { is_forum?: boolean }).is_forum === true;
    const support = topicSupport(chat.type, isForum);
    if (!support.supported) {
      await ctx.reply(`ℹ️ ${support.reason}`);
      return;
    }

    const rights = await botTopicsRight(ctx, chat.id);
    if (!rights.ok) {
      await ctx.reply(`⛔ ${rights.reason}`);
      return;
    }

    const raw = (ctx.match ?? "").toString().trim();
    const [sub = "list", ...rest] = raw.split(/\s+/);
    const tail = raw.slice(sub.length).trim();

    if (sub === "list") {
      const rows = await deps.topics.list(chat.id, 10);
      const lines = [`🧵 <b>FORUM TOPICS</b> — ${escapeHtml(chat.title ?? "")}`, ""];
      if (rows.length === 0) {
        lines.push("<i>No topics recorded yet. Topics created here, or seen in an update, are recorded.</i>");
      } else {
        for (const row of rows) {
          lines.push(`• <code>${row.threadId}</code> ${escapeHtml(row.name)} · ${escapeHtml(row.status)}`);
        }
      }
      lines.push("", "<i>create &lt;name&gt; · edit &lt;id&gt; &lt;name&gt; · close &lt;id&gt; · reopen &lt;id&gt; · delete &lt;id&gt; confirm</i>");
      lines.push("<i>Telegram cannot list topics that already existed, so only topics the bot created or saw appear here.</i>");
      await ctx.reply(lines.join("\n"), { parse_mode: "HTML" });
      return;
    }

    if (sub === "create") {
      const name = tail.slice(0, 120);
      if (!name) {
        await ctx.reply("Use /topics create <name>.");
        return;
      }
      const outcome = await deps.journal.run(
        {
          actionRef: newActionRef("k"),
          updateId: ctx.update.update_id ?? null,
          actorId: ctx.from!.id,
          chatId: chat.id,
          engine: "community",
          actionType: "topic.create",
          args: { name },
          risk: "material",
          authStatus: "telegram_administrator",
          idempotencyKey: `topic:create:${chat.id}:${ctx.update.update_id ?? 0}`,
        },
        () => ctx.api.createForumTopic(chat.id, name),
      );
      if (!outcome.ok) {
        await ctx.reply(`⚠️ Topic was not created (${outcome.state}).\n${topicRemediation(outcome.error)}`);
        return;
      }
      const created = outcome.value as { message_thread_id: number };
      await deps.topics.record({
        chatId: chat.id,
        threadId: created.message_thread_id,
        name,
        status: "open",
        createdBy: ctx.from!.id,
        at: new Date().toISOString(),
      });
      await deps.systemEvents({
        kind: "system",
        actorId: ctx.from!.id,
        chatId: chat.id,
        action: "topic.create",
        outcome: "allowed",
        detail: `thread ${created.message_thread_id}`,
      }).catch(() => undefined);
      await ctx.reply(`✅ Topic <b>${escapeHtml(name)}</b> created · thread <code>${created.message_thread_id}</code>.`, {
        parse_mode: "HTML",
      });
      return;
    }

    if (sub === "edit") {
      const [idRaw, ...nameParts] = rest;
      const threadId = Number(idRaw);
      const name = nameParts.join(" ").slice(0, 120);
      if (!Number.isFinite(threadId) || !name) {
        await ctx.reply("Use /topics edit <thread id> <new name>.");
        return;
      }
      const outcome = await deps.journal.run(
        {
          actionRef: newActionRef("k"),
          updateId: ctx.update.update_id ?? null,
          actorId: ctx.from!.id,
          chatId: chat.id,
          engine: "community",
          actionType: "topic.edit",
          args: { threadId, name },
          risk: "material",
          authStatus: "telegram_administrator",
          idempotencyKey: `topic:edit:${chat.id}:${threadId}:${ctx.update.update_id ?? 0}`,
        },
        () => ctx.api.editForumTopic(chat.id, threadId, { name }),
      );
      if (!outcome.ok) {
        await ctx.reply(`⚠️ Topic was not edited (${outcome.state}).\n${topicRemediation(outcome.error)}`);
        return;
      }
      await deps.topics.record({
        chatId: chat.id,
        threadId,
        name,
        status: "open",
        createdBy: ctx.from!.id,
        at: new Date().toISOString(),
      });
      await ctx.reply(`✅ Topic <code>${threadId}</code> renamed.`, { parse_mode: "HTML" });
      return;
    }

    if (sub === "close" || sub === "reopen") {
      const threadId = Number(rest[0]);
      if (!Number.isFinite(threadId)) {
        await ctx.reply(`Use /topics ${sub} <thread id>.`);
        return;
      }
      const closing = sub === "close";
      try {
        if (closing) await ctx.api.closeForumTopic(chat.id, threadId);
        else await ctx.api.reopenForumTopic(chat.id, threadId);
      } catch (error) {
        await ctx.reply(`⚠️ Telegram rejected that.\n${topicRemediation(String((error as Error).message ?? error))}`);
        return;
      }
      await deps.topics.setStatus(chat.id, threadId, closing ? "closed" : "open");
      await ctx.reply(`${closing ? "🔒 Closed" : "🔓 Reopened"} topic <code>${threadId}</code>.`, { parse_mode: "HTML" });
      return;
    }

    if (sub === "delete") {
      const threadId = Number(rest[0]);
      const confirmed = (rest[1] ?? "").toLowerCase() === "confirm";
      if (!Number.isFinite(threadId)) {
        await ctx.reply("Use /topics delete <thread id> confirm.");
        return;
      }
      if (!confirmed) {
        await ctx.reply(
          `⚠️ Deleting topic <code>${threadId}</code> removes the topic and its messages from Telegram. ` +
            `This cannot be undone.\nSend <code>/topics delete ${threadId} confirm</code> to proceed.`,
          { parse_mode: "HTML" },
        );
        return;
      }
      const outcome = await deps.journal.run(
        {
          actionRef: newActionRef("k"),
          updateId: ctx.update.update_id ?? null,
          actorId: ctx.from!.id,
          chatId: chat.id,
          engine: "community",
          actionType: "topic.delete",
          args: { threadId },
          risk: "irreversible",
          authStatus: "telegram_administrator",
          idempotencyKey: `topic:delete:${chat.id}:${threadId}:${ctx.update.update_id ?? 0}`,
        },
        () => ctx.api.deleteForumTopic(chat.id, threadId),
      );
      if (!outcome.ok) {
        await ctx.reply(`⚠️ Topic was not deleted (${outcome.state}).\n${topicRemediation(outcome.error)}`);
        return;
      }
      await deps.topics.setStatus(chat.id, threadId, "deleted");
      await ctx.reply(`🗑 Topic <code>${threadId}</code> deleted.`, { parse_mode: "HTML" });
      return;
    }

    await ctx.reply("Use /topics list, create, edit, close, reopen or delete.");
  });

  // Kept exported so the inventory suite can see the same rule the command uses.
  void canManageTopics;
}
