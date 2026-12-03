// The configuration identity bug.
//
// patchConfig used to pass a camelCase object into toGroupConfig, which reads snake_case
// columns. Every column the patch did not touch came back as its default, so the cached
// config lost its chat id and title, and the DNA snapshot written on every change was
// stored against chat id 0. Rollback could never find a version, which is exactly what
// production did.
import { GroupRepository, groupToRecord, toGroupConfig, clearGroupCache } from "./.groups.mjs";
import { parseDna, dnaFromGroup, DNA_FIELDS } from "./.dna.mjs";
import { parseLang } from "./.i18n.mjs";

let pass = 0, fail = 0;
const check = (n, c, d = "") => { if (c) { pass++; } else { fail++; console.log(`  FAIL ${n} ${d}`); } };

function store(rows) {
  const client = {
    async filter(query) { return { items: rows.filter((r) => r.chat_id === query.chat_id) }; },
    async create(data) { return { ...data, id: "new" }; },
    async update(id, patch) {
      const row = rows.find((r) => r.id === id);
      if (row) Object.assign(row, patch);
      return {};
    },
  };
  return { client, rows };
}

const base = {
  id: "g1", chat_id: -1005771704485, title: "adda group", chat_type: "supergroup", status: "active",
  antispam_mode: "dry", moderation_mode: "off", filter_mode: "dry", link_policy: "allow",
  language: "ar", member_count: 9, welcome_enabled: false, warn_limit: 4, config_version: 7,
  rules_text: "be kind", dry_run: true, enforcement_enabled: false,
};

console.log("patch identity");
clearGroupCache();
const s = store([structuredClone(base)]);
const repo = new GroupRepository(s.client);
const snapshots = [];
repo.onConfigChange = async (group, actorId) => { snapshots.push({ chatId: group.chatId, title: group.title, actorId }); };

const patched = await repo.patchConfig(-1005771704485, { welcome_enabled: true }, 8435391488);
check("the patched config keeps the real chat id", patched?.chatId === -1005771704485, String(patched?.chatId));
check("the patched config keeps its title", patched?.title === "adda group", patched?.title);
check("the patch is applied", patched?.welcomeEnabled === true);
check("untouched settings survive", patched?.antispamMode === "dry" && patched?.warnLimit === 4 && patched?.rulesText === "be kind");
check("the version increments", patched?.configVersion === 8, String(patched?.configVersion));
check("the actor is recorded", patched?.updatedBy === 8435391488);
check("the snapshot callback receives the real chat id", snapshots[0]?.chatId === -1005771704485, JSON.stringify(snapshots[0]));
check("the stored row keeps the chat id", s.rows[0].chat_id === -1005771704485);

console.log("snapshot content");
const dna = dnaFromGroup(patched);
check("the snapshot holds the chat's own settings", dna.welcome_enabled === true && dna.link_policy === "allow");
check("the snapshot parses back", parseDna(JSON.stringify(dna)) !== null);
check("every DNA field round-trips through a record", DNA_FIELDS.every((field) => {
  const record = groupToRecord(patched);
  return record[field] === (dna)[field];
}));

console.log("language");
check("arabic is preserved, not collapsed to english", parseLang("ar") === "ar");
check("a patched config keeps arabic", toGroupConfig(groupToRecord({ ...patched, language: "ar" })).language === "ar");
check("bengali is preserved", parseLang("bn") === "bn");
check("an unknown language falls back to english", parseLang("xx") === "en");

console.log("snapshot versioning");
const { ConfigVersionRepository } = await import("./.community-access.mjs");
const written = [];
const versionClient = {
  async filter() { return { items: written.map((w, i) => ({ ...w, id: `v${i}` })) }; },
  async create(row) { written.push(row); return row; },
};
const versions = new ConfigVersionRepository(versionClient);
const explicit = await versions.record({ chatId: -100, config: { language: "bn" }, changedBy: 1, reason: "settings_change", version: 9 });
check("an explicit version is honoured", explicit === 9);
check("the snapshot carries the community version", written[0].version === 9);
const auto = await versions.record({ chatId: -100, config: { language: "en" }, changedBy: 1, reason: "settings_change" });
check("without one it follows the stored maximum", auto === 10, String(auto));

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
