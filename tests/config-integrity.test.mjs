// Configuration integrity: the mapping bug of 0.6.8 was not the only place a partial write
// could reset unrelated settings, so every supported field is exercised here.
import { GroupRepository, groupToRecord, toGroupConfig, clearGroupCache } from "./.groups.mjs";
import { dnaFromGroup, DNA_FIELDS } from "./.dna.mjs";
import { ChannelRepository, toChannelConfig } from "./.channels.mjs";
import { mapUser } from "./.users.mjs";
import { ConfigVersionRepository } from "./.community-access.mjs";

let pass = 0, fail = 0;
const check = (n, c, d = "") => { if (c) { pass++; } else { fail++; console.log(`  FAIL ${n} ${d}`); } };

const CHAT = -1005771704485;

function groupStore(row) {
  const rows = [structuredClone(row)];
  const client = {
    async filter(query) { return { items: rows.filter((r) => r.chat_id === query.chat_id) }; },
    async create(data) { return { ...data, id: "new" }; },
    async update(id, patch) { const r = rows.find((x) => x.id === id); if (r) Object.assign(r, patch); return {}; },
  };
  return { client, rows };
}

const fullRow = {
  id: "g1", chat_id: CHAT, title: "adda group", chat_type: "supergroup", status: "active",
  dry_run: false, enforcement_enabled: true, antispam_enabled: false, antispam_mode: "dry",
  flood_window_seconds: 11, flood_max_messages: 9, duplicate_window_seconds: 61, duplicate_max_repeats: 4,
  max_mentions: 6, max_emojis: 13, max_punctuation_run: 11, max_chars: 3900, new_member_grace_seconds: 301,
  filter_mode: "dry", link_policy: "allow", block_invites: false, block_contacts: false, block_forwards: false,
  max_links: 4, block_stickers: false, block_gifs: false, block_documents: false, block_photos: false,
  block_videos: false, moderation_mode: "dry", warn_action: "none", warn_action_minutes: 61,
  mute_default_minutes: 62, appeals_enabled: true, goodbye_enabled: false, goodbye_text: "bye",
  welcome_cleanup: false, welcome_rules_button: false, language: "en", description: "d",
  member_count: 9, member_count_at: "2026-12-03T00:00:00.000Z", notifications_enabled: true,
  antilink_enabled: false, welcome_enabled: false, welcome_text: "welcome", rules_text: "be kind",
  warn_limit: 4, warn_expiry_days: 14, config_version: 12, permissions_ok: true,
  permissions_detail: "", permissions_checked_at: "", registered_by: 8435391488,
  registered_at: "2026-12-01T00:00:00.000Z", updated_by: 8435391488, updated_at: "2026-12-03T00:00:00.000Z",
};

console.log("full round trip");
const roundTripped = toGroupConfig(groupToRecord(toGroupConfig(fullRow)));
const original = toGroupConfig(fullRow);
check("every field survives record -> config -> record", JSON.stringify(roundTripped) === JSON.stringify(original),
  Object.keys(original).filter((k) => JSON.stringify(original[k]) !== JSON.stringify(roundTripped[k])).join(","));

console.log("single-field patches");
const targets = {
  antispam_enabled: true, antispam_mode: "active", filter_mode: "active", link_policy: "deny",
  moderation_mode: "active", warn_action: "mute", warn_limit: 7, warn_expiry_days: 30,
  welcome_enabled: true, welcome_text: "hello", goodbye_enabled: true, goodbye_text: "see you",
  rules_text: "rules", language: "bn", description: "described", dry_run: true,
};
check("every DNA field has a target value", DNA_FIELDS.every((f) => f in targets), DNA_FIELDS.filter((f) => !(f in targets)).join(","));

for (const field of DNA_FIELDS) {
  clearGroupCache();
  const s = groupStore(fullRow);
  const repo = new GroupRepository(s.client);
  const before = dnaFromGroup(toGroupConfig(fullRow));
  const patched = await repo.patchConfig(CHAT, { [field]: targets[field] }, 8435391488);
  const after = dnaFromGroup(patched);
  const changed = JSON.stringify(after[field]) === JSON.stringify(targets[field]);
  const others = DNA_FIELDS.filter((f) => f !== field)
    .filter((f) => JSON.stringify(after[f]) !== JSON.stringify(before[f]));
  check(`${field}: applied and nothing else moved`, changed && others.length === 0, others.join(","));
  check(`${field}: identity preserved`, patched?.chatId === CHAT && patched?.title === "adda group");
  check(`${field}: version incremented`, patched?.configVersion === 13, String(patched?.configVersion));
}

console.log("language keeps protection policy");
clearGroupCache();
{
  const s = groupStore(fullRow);
  const repo = new GroupRepository(s.client);
  const patched = await repo.patchConfig(CHAT, { language: "ar" }, 1);
  check("arabic applied", patched?.language === "ar");
  check("protection policy unchanged", patched?.antispamMode === "dry" && patched?.filterMode === "dry" && patched?.linkPolicy === "allow");
  check("warn policy unchanged", patched?.warnLimit === 4 && patched?.warnAction === "none");
}

console.log("channel configuration");
{
  const row = {
    id: "c1", chat_id: -1003911836508, title: "Itz Adda", chat_type: "channel", status: "active",
    config_version: 3, feature_enabled: true, post_monitoring: true, notifications_enabled: false,
    description: "d", member_count: 2, permissions_ok: true,
  };
  const rows = [row];
  const client = {
    async filter(query) { return { items: rows.filter((r) => r.chat_id === query.chat_id) }; },
    async create(d) { return { ...d, id: "new" }; },
    async update(id, patch) { const r = rows.find((x) => x.id === id); if (r) Object.assign(r, patch); return {}; },
  };
  const repo = new ChannelRepository(client);
  const before = toChannelConfig(row);
  const patched = await repo.patchConfig(-1003911836508, { post_monitoring: false }, 1);
  check("channel chat id survives a patch", patched?.chatId === -1003911836508, String(patched?.chatId));
  check("channel title survives a patch", patched?.title === "Itz Adda", patched?.title);
  check("channel patch applied", patched?.postMonitoring === false);
  check("other channel settings unchanged", patched?.featureEnabled === before.featureEnabled && patched?.notificationsEnabled === before.notificationsEnabled);
  check("channel version incremented", patched?.configVersion === 4, String(patched?.configVersion));
}

console.log("user settings");
{
  const profile = mapUser({ id: "u1", user_id: 8435391488, username: "o", first_name: "O", language: "ar", role: "GLOBAL_OWNER", status: "active", ai_mode: "off", plan: "free" });
  check("user language preserved", profile?.language === "ar");
  check("user id preserved", profile?.userId === 8435391488);
}

console.log("unsafe defaults fail closed");
{
  const empty = toGroupConfig({});
  check("an empty record is a dry run", empty.dryRun === true);
  check("an empty record never enforces", empty.enforcementEnabled === false && empty.antispamEnabled === false);
  check("an empty record never moderates", empty.moderationMode === "off" && empty.filterMode !== "active", `${empty.moderationMode}/${empty.filterMode}`);
  check("an empty record keeps appeals", empty.appealsEnabled === true);
  check("an empty record has no chat id", empty.chatId === 0);
}

console.log("orphaned snapshots");
{
  const rows = [
    { id: "o1", chat_id: 0, version: 1, reason: "settings_change", config: "{}" },
    { id: "o2", chat_id: 0, version: 2, reason: "quarantined:orphan_chat_id_0", config: "{}" },
    { id: "ok", chat_id: CHAT, version: 12, reason: "settings_change", config: "{}" },
  ];
  const updates = [];
  const client = {
    async filter(query) { return { items: rows.filter((r) => r.chat_id === query.chat_id) }; },
    async create(d) { return { ...d, id: "new" }; },
    async update(id, patch) { updates.push([id, patch]); const r = rows.find((x) => x.id === id); if (r) Object.assign(r, patch); return {}; },
  };
  const repo = new ConfigVersionRepository(client);
  check("history ignores snapshots owned by no community", (await repo.history(CHAT, 10)).every((r) => r.chat_id === CHAT));
  check("history still returns the community's own snapshot", (await repo.history(CHAT, 10)).length === 1);
  check("latest is the community's own version", (await repo.latest(CHAT))?.version === 12);
  check("orphans are listed", (await repo.orphans(10)).length === 2);
  check("quarantine marks a record", (await repo.quarantineOrphan("o1")) === true);
  check("quarantine is idempotent in effect", rows.find((r) => r.id === "o1").reason === "quarantined:orphan_chat_id_0");
  check("quarantine never deletes", rows.length === 3);
  check("quarantine never reassigns ownership", rows.every((r) => r.chat_id === 0 || r.chat_id === CHAT));
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
