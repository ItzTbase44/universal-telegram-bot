// Stored administrative roles for a group.
//
// These are bot-side roles only. Telegram's own administrator list is the authority for
// whether someone can act, and it is re-read from Telegram before any administrative
// action. A stored role never grants a Telegram permission.

import { parseRole, type Role } from "./permissions";

export interface StoredRole {
  id: string;
  chatId: number;
  userId: number;
  role: Role;
  active: boolean;
  grantedAt: string;
  grantedBy: number | null;
}

export interface AdminRoleClient {
  filter(
    query: Record<string, unknown>,
    options?: { limit?: number },
  ): Promise<{ items?: Array<Record<string, unknown>> }>;
  create(data: Record<string, unknown>): Promise<Record<string, unknown>>;
  update(id: string, data: Record<string, unknown>): Promise<unknown>;
}

/** Roles that may be granted through the bot. Owner is never grantable here. */
export const GRANTABLE_ROLES: Role[] = ["group_admin", "moderator", "trusted"];

export function isGrantable(role: Role): boolean {
  return GRANTABLE_ROLES.includes(role);
}

function toRole(record: Record<string, unknown>): StoredRole {
  return {
    id: String(record.id ?? ""),
    chatId: Number(record.chat_id ?? 0),
    userId: Number(record.user_id ?? 0),
    role: parseRole(record.role),
    active: record.active !== false,
    grantedAt: String(record.granted_at ?? ""),
    grantedBy: record.granted_by == null ? null : Number(record.granted_by),
  };
}

export class AdminRoleRepository {
  constructor(private readonly client: AdminRoleClient) {}

  async list(chatId: number, limit = 50): Promise<StoredRole[]> {
    try {
      const page = await this.client.filter({ chat_id: chatId, active: true }, { limit });
      return (page.items ?? []).map(toRole).filter((row) => row.id.length > 0 && row.userId > 0);
    } catch {
      return [];
    }
  }

  async find(chatId: number, userId: number): Promise<StoredRole | null> {
    try {
      const page = await this.client.filter({ chat_id: chatId, user_id: userId, active: true }, { limit: 1 });
      const rows = (page.items ?? []).map(toRole).filter((row) => row.id.length > 0);
      return rows[0] ?? null;
    } catch {
      return null;
    }
  }

  async grant(chatId: number, userId: number, role: Role, by: number): Promise<boolean> {
    if (!isGrantable(role)) return false;
    try {
      const existing = await this.find(chatId, userId);
      if (existing) {
        await this.client.update(existing.id, {
          role, active: true, granted_at: new Date().toISOString(), granted_by: by,
        });
        return true;
      }
      await this.client.create({
        chat_id: chatId,
        user_id: userId,
        role,
        active: true,
        granted_at: new Date().toISOString(),
        granted_by: by,
      });
      return true;
    } catch {
      return false;
    }
  }

  async revoke(chatId: number, userId: number): Promise<boolean> {
    try {
      const existing = await this.find(chatId, userId);
      if (!existing) return false;
      await this.client.update(existing.id, { active: false });
      return true;
    } catch {
      return false;
    }
  }
}
