// Smart Clone execution. Extracted from the command so the whole path, including the journal
// decision, can be tested without a Telegram update.
import { DNA_TO_COLUMN, type Dna, type DnaField } from "./dna";
import type { ActionJournal } from "./journal";
import { newActionRef } from "./journal";

export interface CloneGroups {
  patchConfig(chatId: number, patch: Record<string, unknown>, actorId: number): Promise<unknown>;
}

export interface CloneInput {
  sourceId: number;
  sourceVersion: number;
  targetChatId: number;
  sourceDna: Dna;
  actorId: number;
  updateId: number;
}

export type CloneResult =
  | { ok: true; fields: number; patch: Record<string, unknown> }
  | { ok: false; reason: "empty" | "failed" | "uncertain" | "already" };

/**
 * Copies only the allowlisted DNA fields. Member records, messages, invite links and
 * credentials are not part of a DNA snapshot, so they cannot be carried across even by mistake.
 */
export function buildClonePatch(sourceDna: Dna): Record<string, unknown> {
  const patch: Record<string, unknown> = {};
  for (const [field, value] of Object.entries(sourceDna)) {
    const column = DNA_TO_COLUMN[field as DnaField];
    if (column) patch[column] = value;
  }
  return patch;
}

export async function cloneCommunity(
  deps: { groups: CloneGroups; journal: ActionJournal },
  input: CloneInput,
): Promise<CloneResult> {
  const patch = buildClonePatch(input.sourceDna);
  if (Object.keys(patch).length === 0) return { ok: false, reason: "empty" };

  const outcome = await deps.journal.run(
    {
      actionRef: newActionRef("cl"),
      updateId: input.updateId,
      actorId: input.actorId,
      chatId: input.targetChatId,
      engine: "community",
      actionType: "community.clone",
      args: {
        source: input.sourceId,
        destination: input.targetChatId,
        fields: Object.keys(patch).length,
      },
      risk: "material",
      authStatus: "verified",
      idempotencyKey: `clone:${input.targetChatId}:${input.sourceId}:${input.sourceVersion}`,
    },
    () => deps.groups.patchConfig(input.targetChatId, patch, input.actorId),
  );

  if (outcome.ok) {
    const saved = outcome.value as { chatId?: number } | null;
    if (!saved) return { ok: false, reason: "failed" };
    return { ok: true, fields: Object.keys(patch).length, patch };
  }
  if (outcome.state === "REFUSED") return { ok: false, reason: "already" };
  return { ok: false, reason: outcome.state === "UNCERTAIN" ? "uncertain" : "failed" };
}
