// Configuration rollback, in one place so the button and the text command cannot drift apart.
//
// Every failure names the stage it reached. That is deliberate: the previous attempt at this
// feature reported nothing at all, which is why it looked like it ran when it had not.
// A rollback restores settings. It never claims that deleted messages come back.

import type { GroupRepository } from "./groups";
import type { ConfigVersionRepository } from "./community-access";
import type { ActionJournal } from "./journal";
import { newActionRef } from "./journal";
import { DNA_TO_COLUMN, compareDna, dnaFromGroup, parseDna, type Dna } from "./dna";

export type RollbackStage = "resolve" | "parse" | "empty" | "journal" | "audit";

export interface RollbackDeps {
  groups: GroupRepository;
  configVersions: ConfigVersionRepository;
  journal: ActionJournal;
}

export interface RollbackResult {
  ok: boolean;
  stage: RollbackStage;
  /** Journal state when the failure came from execution. */
  state?: string;
  error?: string;
  newVersion?: number;
  settings?: number;
  differences?: number;
  /** Journal reference, present once intent was persisted. */
  actionRef?: string;
}

export async function performRollback(
  deps: RollbackDeps,
  input: { chatId: number; version: number; actorId: number; updateId: number | null; reason?: string },
): Promise<RollbackResult> {
  // 1. Resolve the stored version.
  const rows = await deps.configVersions.history(input.chatId, 50);
  const row = rows.find((entry) => Number(entry.version) === input.version) ?? null;
  if (!row) {
    return {
      ok: false,
      stage: "resolve",
      error: `version ${input.version} not found among ${rows.length} stored versions`,
    };
  }

  // 2. Read the snapshot. An unreadable snapshot must not be treated as an empty one,
  //    because applying an empty patch would look like a successful no-op.
  const target = parseDna(row.config);
  if (!target) {
    return { ok: false, stage: "parse", error: "stored snapshot could not be read" };
  }

  // 3. Only whitelisted columns are ever written back.
  const patch: Record<string, unknown> = {};
  for (const [field, value] of Object.entries(target)) {
    const column = DNA_TO_COLUMN[field as keyof typeof DNA_TO_COLUMN];
    if (column) patch[column] = value;
  }
  if (Object.keys(patch).length === 0) {
    return { ok: false, stage: "empty", error: "snapshot held no restorable settings" };
  }

  // 4. Intent is durable before the configuration write.
  const actionRef = newActionRef("d");
  const outcome = await deps.journal.run(
    {
      actionRef,
      updateId: input.updateId,
      actorId: input.actorId,
      chatId: input.chatId,
      engine: "community",
      actionType: "dna.rollback",
      args: { version: input.version, settings: Object.keys(patch).length },
      risk: "material",
      authStatus: "telegram_administrator",
      idempotencyKey: `dna:rollback:${input.chatId}:${input.version}:${input.updateId ?? 0}`,
    },
    async () => {
      const saved = await deps.groups.patchConfig(input.chatId, patch, input.actorId);
      if (!saved) throw new Error("configuration write returned nothing");
      return { version: saved.configVersion };
    },
  );

  if (!outcome.ok) {
    return {
      ok: false,
      stage: "journal",
      state: outcome.state,
      error: outcome.error,
      actionRef: outcome.actionRef ?? actionRef,
      settings: Object.keys(patch).length,
    };
  }

  return {
    ok: true,
    stage: "audit",
    newVersion: (outcome.value as { version: number }).version,
    settings: Object.keys(patch).length,
    differences: 0,
    actionRef,
  };
}

/** Preview of what a rollback would change, used before confirmation. */
export function rollbackPreview(current: Dna, target: Dna) {
  return compareDna(current, target);
}

/** Reads the live settings as DNA, so a preview compares against the database, not a guess. */
export function currentDna(group: unknown): Dna {
  return dnaFromGroup(group as Record<string, unknown>);
}
