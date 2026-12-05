// NEXUS VAULT persistence: Telegram file references, never file bytes.
//
// A row stores the Telegram file_id/file_unique_id plus metadata. The bot can resend a file only
// while Telegram still honours that reference, so retrieval reports failure honestly instead of
// promising permanent availability. Rows are scoped to the chat they were added in (tenant).

export type VaultStatus = "ACTIVE" | "DELETED";
export type VaultCategory = "images" | "videos" | "documents" | "audio" | "other";

export interface VaultFile {
  id: string;
  tenantChatId: number;
  ownerUserId: number;
  fileId: string;
  fileUniqueId: string;
  name: string;
  category: VaultCategory;
  tags: string;
  size: number;
  mime: string;
  status: VaultStatus;
  createdAt: string;
}

export interface VaultClient {
  filter(query: Record<string, unknown>, options?: { limit?: number; sort?: string }): Promise<{ items?: Array<Record<string, unknown>> }>;
  create(data: Record<string, unknown>): Promise<Record<string, unknown>>;
  update(id: string, data: Record<string, unknown>): Promise<Record<string, unknown>>;
}

const CATEGORIES: VaultCategory[] = ["images", "videos", "documents", "audio", "other"];

export function parseCategory(value: unknown): VaultCategory {
  const raw = String(value ?? "").toLowerCase();
  return (CATEGORIES as string[]).includes(raw) ? (raw as VaultCategory) : "other";
}

export function isCategory(value: unknown): value is VaultCategory {
  return typeof value === "string" && (CATEGORIES as string[]).includes(value);
}

export function mapFile(record: Record<string, unknown>): VaultFile {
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
    createdAt: String(record.created_date ?? ""),
  };
}

export function humanSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "unknown size";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/** Normalises a search term and matches name or tags, case-insensitively. */
export function matches(file: VaultFile, term: string): boolean {
  const needle = term.trim().toLowerCase();
  if (needle === "") return true;
  return file.name.toLowerCase().includes(needle) || file.tags.toLowerCase().includes(needle);
}

export class VaultRepository {
  constructor(private readonly client: VaultClient) {}

  async register(input: {
    tenantChatId: number;
    ownerUserId: number;
    fileId: string;
    fileUniqueId: string;
    name: string;
    category: VaultCategory;
    size?: number;
    mime?: string;
    tags?: string;
  }): Promise<VaultFile | null> {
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
        status: "ACTIVE",
      });
      return mapFile(row);
    } catch {
      return null;
    }
  }

  async get(id: string): Promise<VaultFile | null> {
    try {
      const page = await this.client.filter({ id }, { limit: 1 });
      const row = (page.items ?? [])[0];
      return row ? mapFile(row) : null;
    } catch {
      return null;
    }
  }

  async list(tenantChatId: number, limit = 8): Promise<VaultFile[]> {
    try {
      const page = await this.client.filter({ tenant_chat_id: tenantChatId }, { limit: 40, sort: "-created_date" });
      return (page.items ?? []).map(mapFile).filter((file) => file.status === "ACTIVE").slice(0, limit);
    } catch {
      return [];
    }
  }

  async search(tenantChatId: number, term: string, category?: VaultCategory, limit = 8): Promise<VaultFile[]> {
    const all = await this.list(tenantChatId, 40);
    return all.filter((file) => matches(file, term) && (!category || file.category === category)).slice(0, limit);
  }

  /** Duplicate identification is by Telegram's file_unique_id within the same tenant. */
  async findDuplicate(tenantChatId: number, fileUniqueId: string): Promise<VaultFile | null> {
    const all = await this.list(tenantChatId, 40);
    return all.find((file) => file.fileUniqueId === fileUniqueId) ?? null;
  }

  async rename(id: string, name: string): Promise<boolean> {
    try {
      await this.client.update(id, { name: name.slice(0, 120) });
      return true;
    } catch {
      return false;
    }
  }

  async setTags(id: string, tags: string): Promise<boolean> {
    try {
      await this.client.update(id, { tags: tags.slice(0, 200) });
      return true;
    } catch {
      return false;
    }
  }

  async move(id: string, category: VaultCategory): Promise<boolean> {
    try {
      await this.client.update(id, { category });
      return true;
    } catch {
      return false;
    }
  }

  /** Soft delete: the row stays for history, the file stops appearing in listings. */
  async remove(id: string): Promise<boolean> {
    try {
      await this.client.update(id, { status: "DELETED" });
      return true;
    } catch {
      return false;
    }
  }

  async count(tenantChatId: number): Promise<{ value: number; exact: boolean }> {
    try {
      const page = await this.client.filter({ tenant_chat_id: tenantChatId }, { limit: 40 });
      const items = page.items ?? [];
      return { value: items.filter((row) => mapFile(row).status === "ACTIVE").length, exact: items.length < 40 };
    } catch {
      return { value: 0, exact: false };
    }
  }
}
