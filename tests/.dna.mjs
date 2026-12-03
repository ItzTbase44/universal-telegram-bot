// src/lib/dna.ts
var DNA_FIELDS = [
  "antispam_enabled",
  "antispam_mode",
  "filter_mode",
  "link_policy",
  "moderation_mode",
  "warn_action",
  "warn_limit",
  "warn_expiry_days",
  "welcome_enabled",
  "welcome_text",
  "goodbye_enabled",
  "goodbye_text",
  "rules_text",
  "language",
  "description",
  "dry_run"
];
function pickDna(source) {
  const dna = {};
  for (const field of DNA_FIELDS) {
    if (source[field] !== void 0) dna[field] = source[field];
  }
  return dna;
}
function parseDna(raw) {
  if (raw && typeof raw === "object" && !Array.isArray(raw)) {
    return pickDna(raw);
  }
  if (typeof raw !== "string" || raw.length === 0) return null;
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
    return pickDna(parsed);
  } catch {
    return null;
  }
}
function compareDna(from, to) {
  const differences = [];
  for (const field of DNA_FIELDS) {
    const a = from[field];
    const b = to[field];
    if (JSON.stringify(a ?? null) !== JSON.stringify(b ?? null)) {
      differences.push({ field, from: a ?? null, to: b ?? null });
    }
  }
  return differences;
}
function show(value) {
  if (value === null || value === void 0) return "\u2014";
  if (typeof value === "boolean") return value ? "on" : "off";
  const text = String(value);
  return text.length > 40 ? `${text.slice(0, 37)}...` : text;
}
function renderDifferences(differences) {
  if (differences.length === 0) return "No differences.";
  return differences.slice(0, 12).map((d) => `\u2022 ${d.field}: ${show(d.from)} \u2192 ${show(d.to)}`).join("\n");
}
function validateImport(raw) {
  const text = raw.trim();
  if (text.length === 0) return { ok: false, reason: "nothing to import" };
  if (text.length > 4e3) return { ok: false, reason: "payload too large" };
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { ok: false, reason: "not valid JSON" };
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return { ok: false, reason: "expected a JSON object" };
  }
  const source = parsed;
  const candidate = source.dna && typeof source.dna === "object" ? source.dna : source;
  const known = Object.keys(candidate).filter((key) => DNA_FIELDS.includes(key));
  if (known.length === 0) return { ok: false, reason: "no supported setting found" };
  const unknown = Object.keys(candidate).filter((key) => !DNA_FIELDS.includes(key));
  if (unknown.length > 0) {
    return { ok: false, reason: `unsupported setting: ${unknown.slice(0, 3).join(", ")}` };
  }
  const dna = pickDna(candidate);
  for (const [field, value] of Object.entries(dna)) {
    if (typeof value === "string" && value.length > 2e3) {
      return { ok: false, reason: `${field} is too long` };
    }
  }
  return { ok: true, dna };
}
function exportDna(chatId, title, dna) {
  return JSON.stringify(
    { schema: "itzgcm.dna.v1", chat_id: chatId, title, exported_at: (/* @__PURE__ */ new Date()).toISOString(), dna },
    null,
    2
  );
}
function dnaFromGroup(group) {
  return pickDna({
    antispam_enabled: group.antispamEnabled,
    antispam_mode: group.antispamMode,
    filter_mode: group.filterMode,
    link_policy: group.linkPolicy,
    moderation_mode: group.moderationMode,
    warn_action: group.warnAction,
    warn_limit: group.warnLimit,
    warn_expiry_days: group.warnExpiryDays,
    welcome_enabled: group.welcomeEnabled,
    welcome_text: group.welcomeText,
    goodbye_enabled: group.goodbyeEnabled,
    goodbye_text: group.goodbyeText,
    rules_text: group.rulesText,
    language: group.language,
    description: group.description,
    dry_run: group.dryRun
  });
}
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
export {
  DNA_FIELDS,
  DNA_TO_COLUMN,
  compareDna,
  dnaFromGroup,
  exportDna,
  parseDna,
  pickDna,
  renderDifferences,
  validateImport
};
