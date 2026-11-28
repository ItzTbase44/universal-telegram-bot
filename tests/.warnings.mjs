// src/lib/warnings.ts
var PAGE = 200;
var MAX_PAGES = 5;
function iso(value) {
  if (value instanceof Date) return value.toISOString();
  return String(value ?? "");
}
function mapRow(record) {
  return {
    id: String(record.id ?? ""),
    chatId: Number(record.chat_id ?? 0),
    userId: Number(record.user_id ?? 0),
    updateId: Number(record.update_id ?? 0),
    messageId: record.message_id == null ? null : Number(record.message_id),
    reason: String(record.reason ?? ""),
    source: String(record.source ?? "auto"),
    state: String(record.state ?? "active"),
    expiresAt: iso(record.expires_at),
    createdAt: iso(record.created_date ?? record.created_at),
    issuedBy: record.revoked_by == null ? null : Number(record.revoked_by)
  };
}
var WarningRepository = class {
  constructor(client) {
    this.client = client;
  }
  /** One row per issuance attempt. Duplicates are expected and deduplicated at read. */
  async issue(input) {
    const now = Date.now();
    try {
      await this.client.create({
        chat_id: input.chatId,
        user_id: input.userId,
        update_id: input.updateId,
        message_id: input.messageId,
        reason: input.reason.slice(0, 200),
        source: input.source,
        state: "active",
        revoked_by: null,
        revoked_at: null,
        last_at: new Date(now).toISOString(),
        expires_at: new Date(now + input.expiryDays * 864e5).toISOString()
      });
      return { ok: true };
    } catch (error) {
      return { ok: false, error: String(error).slice(0, 140) };
    }
  }
  /**
   * Every active, unexpired row for one member of one group.
   * Offset pagination is unavailable on this platform, so paging uses a created_date
   * cursor. If the cursor cannot advance, the result is marked unreliable rather than
   * silently returning a partial list.
   */
  async activeRows(chatId, userId, nowIso) {
    const seen = /* @__PURE__ */ new Map();
    let cursor = null;
    let pages = 0;
    let more = true;
    let reliable = true;
    let reason = "";
    while (more) {
      if (pages >= MAX_PAGES) {
        reliable = false;
        reason = "page_cap_reached";
        break;
      }
      const query = {
        chat_id: chatId,
        user_id: userId,
        state: "active",
        expires_at: { $gt: nowIso }
      };
      if (cursor) query.created_date = { $lte: cursor };
      let page;
      try {
        page = await this.client.filter(query, { limit: PAGE, sort: "-created_date" });
      } catch {
        return { rows: [...seen.values()], reliable: false, reason: "storage_unavailable" };
      }
      const items = page?.items ?? [];
      let fresh = 0;
      for (const item of items) {
        const row = mapRow(item);
        if (row.id && !seen.has(row.id)) {
          seen.set(row.id, row);
          fresh += 1;
        }
      }
      pages += 1;
      more = page?.has_more === true && items.length > 0;
      if (more) {
        const next = iso(items[items.length - 1]?.created_date);
        if (!next || fresh === 0) {
          reliable = false;
          reason = "cursor_stalled";
          break;
        }
        cursor = next;
      }
    }
    const rows = [...seen.values()].sort((a, b) => {
      if (a.createdAt !== b.createdAt) return a.createdAt < b.createdAt ? 1 : -1;
      return a.id < b.id ? 1 : -1;
    });
    return { rows, reliable, reason };
  }
  async count(chatId, userId, nowIso) {
    const { rows, reliable, reason } = await this.activeRows(chatId, userId, nowIso);
    const distinct = new Set(rows.map((row) => row.updateId)).size;
    return { distinct, rows: rows.length, reliable, reason };
  }
  /** Revokes the newest active warning. Returns null when none could be revoked. */
  async revokeLatest(chatId, userId, actorId, nowIso) {
    const { rows, reliable } = await this.activeRows(chatId, userId, nowIso);
    if (!reliable || rows.length === 0) return null;
    const target = rows[0];
    if (!target) return null;
    const copies = rows.filter((row) => row.updateId === target.updateId);
    const revokedAt = (/* @__PURE__ */ new Date()).toISOString();
    let revoked = 0;
    for (const copy of copies) {
      try {
        await this.client.update(copy.id, { state: "revoked", revoked_by: actorId, revoked_at: revokedAt });
        revoked += 1;
      } catch {
      }
    }
    return revoked > 0 ? target : null;
  }
};
export {
  WarningRepository
};
