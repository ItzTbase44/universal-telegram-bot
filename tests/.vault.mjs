// src/lib/vault.ts
var CATEGORIES = ["images", "videos", "documents", "audio", "other"];
function parseCategory(value) {
  const raw = String(value ?? "").toLowerCase();
  return CATEGORIES.includes(raw) ? raw : "other";
}
function isCategory(value) {
  return typeof value === "string" && CATEGORIES.includes(value);
}
function mapFile(record) {
  return {
    id: String(record.id ?? ""),
    tenantChatId: Number(record.tenant_chat_id ?? 0),
    ownerUserId: Number(record.owner_user_id ?? 0),
    fileId: String(record.file_id ?? ""),
    fileUniqueId: String(record.file_unique_id ?? ""),
    name: String(record.name ?? "").slice(0, 120),
    category: parseCategory(record.category),
    tags: String(record.tags ?? ""),
    size: Number(record.size ?? 0),
    mime: String(record.mime ?? ""),
    status: String(record.status ?? "ACTIVE").toUpperCase() === "DELETED" ? "DELETED" : "ACTIVE",
    createdAt: String(record.created_date ?? "")
  };
}
function humanSize(bytes) {
  if (!Number.isFinite(bytes) || bytes <= 0) return "unknown size";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
function matches(file, term) {
  const needle = term.trim().toLowerCase();
  if (needle === "") return true;
  return file.name.toLowerCase().includes(needle) || file.tags.toLowerCase().includes(needle);
}
var VaultRepository = class {
  constructor(client) {
    this.client = client;
  }
  async register(input) {
    try {
      const row = await this.client.create({
        tenant_chat_id: input.tenantChatId,
        owner_user_id: input.ownerUserId,
        file_id: input.fileId,
        file_unique_id: input.fileUniqueId,
        name: input.name.slice(0, 120),
        category: input.category,
        size: input.size ?? 0,
        mime: (input.mime ?? "").slice(0, 80),
        tags: (input.tags ?? "").slice(0, 200),
        status: "ACTIVE"
      });
      return mapFile(row);
    } catch {
      return null;
    }
  }
  async get(id) {
    try {
      const page = await this.client.filter({ id }, { limit: 1 });
      const row = (page.items ?? [])[0];
      return row ? mapFile(row) : null;
    } catch {
      return null;
    }
  }
  async list(tenantChatId, limit = 8) {
    try {
      const page = await this.client.filter({ tenant_chat_id: tenantChatId }, { limit: 40, sort: "-created_date" });
      return (page.items ?? []).map(mapFile).filter((file) => file.status === "ACTIVE").slice(0, limit);
    } catch {
      return [];
    }
  }
  async search(tenantChatId, term, category, limit = 8) {
    const all = await this.list(tenantChatId, 40);
    return all.filter((file) => matches(file, term) && (!category || file.category === category)).slice(0, limit);
  }
  /** Duplicate identification is by Telegram's file_unique_id within the same tenant. */
  async findDuplicate(tenantChatId, fileUniqueId) {
    const all = await this.list(tenantChatId, 40);
    return all.find((file) => file.fileUniqueId === fileUniqueId) ?? null;
  }
  async rename(id, name) {
    try {
      await this.client.update(id, { name: name.slice(0, 120) });
      return true;
    } catch {
      return false;
    }
  }
  async setTags(id, tags) {
    try {
      await this.client.update(id, { tags: tags.slice(0, 200) });
      return true;
    } catch {
      return false;
    }
  }
  async move(id, category) {
    try {
      await this.client.update(id, { category });
      return true;
    } catch {
      return false;
    }
  }
  /** Soft delete: the row stays for history, the file stops appearing in listings. */
  async remove(id) {
    try {
      await this.client.update(id, { status: "DELETED" });
      return true;
    } catch {
      return false;
    }
  }
  async count(tenantChatId) {
    try {
      const page = await this.client.filter({ tenant_chat_id: tenantChatId }, { limit: 40 });
      const items = page.items ?? [];
      return { value: items.filter((row) => mapFile(row).status === "ACTIVE").length, exact: items.length < 40 };
    } catch {
      return { value: 0, exact: false };
    }
  }
};
export {
  VaultRepository,
  humanSize,
  isCategory,
  mapFile,
  matches,
  parseCategory
};
