// Shared "is this member exempt from automated judgement" check.
//
// Owners are free to test against the configuration list. Everyone else is verified
// with Telegram and cached briefly. A null result means the answer could not be
// established, and callers must then make no claim about the member at all.

import type { Context } from "grammy/web";
import type { BotDeps } from "../types";
import { isOwner } from "../middleware/owner";

const TTL_MS = 300_000;
const MAX_ENTRIES = 2000;
const cache = new Map<string, { staff: boolean; at: number }>();

export function resetExemptionCache(): void {
  cache.clear();
}

function remember(key: string, staff: boolean): void {
  cache.set(key, { staff, at: Date.now() });
  while (cache.size > MAX_ENTRIES) {
    const oldest = cache.keys().next().value;
    if (oldest === undefined) break;
    cache.delete(oldest);
  }
}

/** true = exempt, false = not exempt, null = unknown, so skip the message. */
export async function isExempt(
  ctx: Context,
  deps: BotDeps,
  userId: number,
): Promise<boolean | null> {
  if (isOwner(deps, userId)) return true;
  const chatId = ctx.chat?.id;
  if (chatId === undefined) return null;

  const key = `${chatId}:${userId}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.staff;

  try {
    const member = await ctx.api.getChatMember(chatId, userId);
    const staff = member.status === "administrator" || member.status === "creator";
    remember(key, staff);
    return staff;
  } catch {
    return null;
  }
}
