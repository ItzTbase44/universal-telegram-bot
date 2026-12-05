// src/lib/studio.ts
var STATUSES = ["DRAFT", "PUBLISHING", "PUBLISHED", "FAILED", "UNCERTAIN"];
function parseStudioStatus(value) {
  const raw = String(value ?? "").toUpperCase();
  return STATUSES.includes(raw) ? raw : "DRAFT";
}
function mapPost(record) {
  return {
    id: String(record.id ?? ""),
    actorId: Number(record.actor_id ?? 0),
    body: String(record.body ?? ""),
    destChatId: Number(record.dest_chat_id ?? 0),
    title: String(record.title ?? ""),
    status: parseStudioStatus(record.status),
    telegramMessageId: Number(record.telegram_message_id ?? 0),
    error: String(record.error ?? ""),
    publishedAt: String(record.published_at ?? ""),
    createdAt: String(record.created_date ?? ""),
    mediaKind: String(record.media_kind ?? "text"),
    fileId: String(record.file_id ?? "")
  };
}
var StudioRepository = class {
  constructor(client) {
    this.client = client;
  }
  async createDraft(input) {
    try {
      const row = await this.client.create({
        actor_id: input.actorId,
        body: input.body.slice(0, 4096),
        dest_chat_id: input.destChatId,
        title: (input.title ?? "").slice(0, 120),
        status: "DRAFT",
        media_kind: input.mediaKind ?? "text",
        file_id: (input.fileId ?? "").slice(0, 200)
      });
      return mapPost(row);
    } catch {
      return null;
    }
  }
  async get(id) {
    try {
      const page = await this.client.filter({ id }, { limit: 1 });
      const row = (page.items ?? [])[0];
      return row ? mapPost(row) : null;
    } catch {
      return null;
    }
  }
  async setStatus(id, status, extra = {}) {
    try {
      await this.client.update(id, {
        status,
        ...extra.telegramMessageId !== void 0 ? { telegram_message_id: extra.telegramMessageId } : {},
        ...extra.error !== void 0 ? { error: extra.error.slice(0, 300) } : {},
        ...status === "PUBLISHED" ? { published_at: (/* @__PURE__ */ new Date()).toISOString() } : {}
      });
      return true;
    } catch {
      return false;
    }
  }
  async recent(actorId, limit = 5) {
    try {
      const page = await this.client.filter({ actor_id: actorId }, { limit, sort: "-created_date" });
      return (page.items ?? []).map(mapPost);
    } catch {
      return [];
    }
  }
};
export {
  StudioRepository,
  mapPost,
  parseStudioStatus
};
