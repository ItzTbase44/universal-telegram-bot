// src/lib/channel-posts.ts
var ChannelPostRepository = class {
  constructor(client) {
    this.client = client;
  }
  async alreadyRecorded(chatId, messageId, kind) {
    try {
      const page = await this.client.filter(
        { chat_id: chatId, message_id: messageId, kind },
        { limit: 1 }
      );
      return (page.items ?? []).length > 0;
    } catch {
      return true;
    }
  }
  async record(event) {
    try {
      await this.client.create({
        chat_id: event.chatId,
        message_id: event.messageId,
        kind: event.kind,
        post_type: event.postType,
        has_caption: event.hasCaption,
        text_length: event.textLength,
        at: (/* @__PURE__ */ new Date()).toISOString(),
        expires_at: new Date(Date.now() + 90 * 24 * 60 * 60 * 1e3).toISOString()
      });
      return true;
    } catch {
      return false;
    }
  }
  async recent(chatId, limit = 10) {
    try {
      const page = await this.client.filter({ chat_id: chatId }, { limit, sort: "-at" });
      return (page.items ?? []).map((record) => ({
        chatId: Number(record.chat_id ?? 0),
        messageId: Number(record.message_id ?? 0),
        kind: String(record.kind ?? "post") === "edited" ? "edited" : "post",
        postType: String(record.post_type ?? "other"),
        hasCaption: record.has_caption === true,
        textLength: Number(record.text_length ?? 0)
      }));
    } catch {
      return [];
    }
  }
  async count(chatId, cap = 200) {
    try {
      const page = await this.client.filter({ chat_id: chatId }, { limit: cap });
      const items = page.items ?? [];
      return { value: items.length, exact: page.has_more !== true && items.length < cap };
    } catch {
      return { value: 0, exact: false };
    }
  }
};
export {
  ChannelPostRepository
};
