// Per-group filter rule storage with a bounded cache.
//
// Rules are read only when a group has filtering switched on, so a group that never
// enables filters pays nothing. The cache is short-lived because a rule change must
// take effect quickly, and a stale rule can only cause a missed detection.

import type { FilterRule } from "../modules/filters/engine";

export interface FilterStoreClient {
  filter(
    query: Record<string, unknown>,
    options?: { limit?: number },
  ): Promise<{ items?: Array<Record<string, unknown>> }>;
  create(data: Record<string, unknown>): Promise<Record<string, unknown>>;
  update(id: string, data: Record<string, unknown>): Promise<unknown>;
  delete(id: string): Promise<unknown>;
}

const TTL_MS = 300_000;
const MAX_CACHE = 200;
const MAX_RULES_PER_GROUP = 60;

interface Entry {
  rules: FilterRule[];
  fetchedAt: number;
}

function toRule(record: Record<string, unknown>): FilterRule {
  return {
    id: String(record.id ?? ""),
    kind: String(record.kind ?? ""),
    pattern: String(record.pattern ?? ""),
    flags: String(record.flags ?? ""),
    enabled: record.enabled !== false,
  };
}

export class FilterRepository {
  private readonly cache = new Map<number, Entry>();

  constructor(private readonly client: FilterStoreClient) {}

  private remember(chatId: number, rules: FilterRule[]): void {
    this.cache.delete(chatId);
    this.cache.set(chatId, { rules, fetchedAt: Date.now() });
    while (this.cache.size > MAX_CACHE) {
      const oldest = this.cache.keys().next().value;
      if (oldest === undefined) break;
      this.cache.delete(oldest);
    }
  }

  invalidate(chatId?: number): void {
    if (chatId === undefined) this.cache.clear();
    else this.cache.delete(chatId);
  }

  async list(chatId: number): Promise<FilterRule[]> {
    const hit = this.cache.get(chatId);
    if (hit && Date.now() - hit.fetchedAt <= TTL_MS) return hit.rules;
    try {
      const page = await this.client.filter({ chat_id: chatId }, { limit: MAX_RULES_PER_GROUP });
      const rules = (page.items ?? []).map(toRule).filter((rule) => rule.id.length > 0);
      this.remember(chatId, rules);
      return rules;
    } catch {
      // A failed read returns nothing and is not cached, so the next message retries.
      return [];
    }
  }

  async add(
    chatId: number,
    rule: { kind: string; pattern: string; flags: string; note: string; actorId: number },
  ): Promise<{ ok: boolean; error?: string }> {
    try {
      await this.client.create({
        chat_id: chatId,
        kind: rule.kind,
        pattern: rule.pattern.slice(0, 200),
        flags: rule.flags,
        note: rule.note.slice(0, 200),
        enabled: true,
        created_by: rule.actorId,
        created_at: new Date().toISOString(),
      });
      this.invalidate(chatId);
      return { ok: true };
    } catch (error) {
      return { ok: false, error: String(error).slice(0, 120) };
    }
  }

  async remove(chatId: number, ruleId: string): Promise<boolean> {
    try {
      await this.client.delete(ruleId);
      this.invalidate(chatId);
      return true;
    } catch {
      return false;
    }
  }

  async toggle(chatId: number, ruleId: string, isEnabled: boolean): Promise<boolean> {
    try {
      await this.client.update(ruleId, { enabled: isEnabled });
      this.invalidate(chatId);
      return true;
    } catch {
      return false;
    }
  }
}

export const FILTER_LIMITS = { MAX_RULES_PER_GROUP, MAX_CACHE, TTL_MS };
