// src/lib/dna.ts
var DNA_TO_COLUMN = {
  antispam_enabled: "antispam_enabled",
  antispam_mode: "antispam_mode",
  filter_mode: "filter_mode",
  link_policy: "link_policy",
  moderation_mode: "moderation_mode",
  warn_action: "warn_action",
  warn_limit: "warn_limit",
  warn_expiry_days: "warn_expiry_days",
  welcome_enabled: "welcome_enabled",
  welcome_text: "welcome_text",
  goodbye_enabled: "goodbye_enabled",
  goodbye_text: "goodbye_text",
  rules_text: "rules_text",
  language: "language",
  description: "description",
  dry_run: "dry_run"
};

// src/lib/journal.ts
function newActionRef(prefix, now = Date.now(), random = Math.random()) {
  const time = now.toString(36).slice(-6);
  const noise = Math.floor(random * 46656).toString(36).padStart(3, "0");
  return `${prefix}${time}${noise}`.slice(0, 16);
}

// src/lib/clone.ts
function buildClonePatch(sourceDna) {
  const patch = {};
  for (const [field, value] of Object.entries(sourceDna)) {
    const column = DNA_TO_COLUMN[field];
    if (column) patch[column] = value;
  }
  return patch;
}
async function cloneCommunity(deps, input) {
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
        fields: Object.keys(patch).length
      },
      risk: "material",
      authStatus: "verified",
      idempotencyKey: `clone:${input.targetChatId}:${input.sourceId}:${input.sourceVersion}`
    },
    () => deps.groups.patchConfig(input.targetChatId, patch, input.actorId)
  );
  if (outcome.ok) {
    const saved = outcome.value;
    if (!saved) return { ok: false, reason: "failed" };
    return { ok: true, fields: Object.keys(patch).length, patch };
  }
  if (outcome.state === "REFUSED") return { ok: false, reason: "already" };
  return { ok: false, reason: outcome.state === "UNCERTAIN" ? "uncertain" : "failed" };
}
export {
  buildClonePatch,
  cloneCommunity
};
