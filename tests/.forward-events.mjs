// src/lib/forward-events.ts
var ForwardEventRepository = class {
  constructor(client) {
    this.client = client;
  }
  /** Fails closed: an unreadable store is treated as already delivered. */
  async alreadyHandled(key) {
    try {
      const page = await this.client.filter({ dedupe_key: key }, { limit: 1 });
      return (page.items ?? []).length > 0;
    } catch {
      return true;
    }
  }
  async record(event) {
    try {
      await this.client.create({
        route_id: event.routeId,
        dedupe_key: event.dedupeKey,
        source_chat_id: event.sourceChatId,
        source_message_id: event.sourceMessageId,
        dest_chat_id: event.destChatId,
        status: event.status,
        attempts: event.attempts,
        telegram_message_id: event.telegramMessageId,
        error: event.error.slice(0, 160),
        at: (/* @__PURE__ */ new Date()).toISOString(),
        expires_at: new Date(Date.now() + 60 * 24 * 60 * 60 * 1e3).toISOString()
      });
      return true;
    } catch {
      return false;
    }
  }
  async recent(routeId, limit = 5) {
    try {
      const page = await this.client.filter({ route_id: routeId }, { limit, sort: "-at" });
      return page.items ?? [];
    } catch {
      return [];
    }
  }
  async count(routeId, cap = 200) {
    try {
      const page = await this.client.filter({ route_id: routeId }, { limit: cap });
      const items = page.items ?? [];
      return { value: items.length, exact: page.has_more !== true && items.length < cap };
    } catch {
      return { value: 0, exact: false };
    }
  }
};
export {
  ForwardEventRepository
};
