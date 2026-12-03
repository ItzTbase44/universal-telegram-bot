// Community DNA: an append-only, non-secret snapshot of a community's settings, with
// comparison, restore and export.
//
// Boundaries that never move:
//   - Only whitelisted settings are stored, exported or restored. No token, no secret,
//     no member identity, no message content, no invite link.
//   - A restore changes settings. It cannot bring back a deleted message, a removed
//     member or an old message history, and the interface says so.

export const DNA_FIELDS = [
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
  "dry_run",
] as const;

export type DnaField = (typeof DNA_FIELDS)[number];
export type Dna = Partial<Record<DnaField, unknown>>;

export interface VersionView {
  version: number;
  at: string;
  reason: string;
  dna: Dna;
}

/** Keeps only whitelisted keys, so a snapshot can never smuggle a secret. */
export function pickDna(source: Record<string, unknown>): Dna {
  const dna: Dna = {};
  for (const field of DNA_FIELDS) {
    if (source[field] !== undefined) dna[field] = source[field];
  }
  return dna;
}

export function parseDna(raw: unknown): Dna | null {
  // A snapshot may arrive as JSON text or as an already-parsed object, depending on how the
  // entity client returns it. Both are the same data.
  if (raw && typeof raw === "object" && !Array.isArray(raw)) {
    return pickDna(raw as Record<string, unknown>);
  }
  if (typeof raw !== "string" || raw.length === 0) return null;
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
    return pickDna(parsed);
  } catch {
    return null;
  }
}

export interface Difference {
  field: DnaField;
  from: unknown;
  to: unknown;
}

/** Field-by-field difference between two snapshots. Pure and order-stable. */
export function compareDna(from: Dna, to: Dna): Difference[] {
  const differences: Difference[] = [];
  for (const field of DNA_FIELDS) {
    const a = from[field];
    const b = to[field];
    if (JSON.stringify(a ?? null) !== JSON.stringify(b ?? null)) {
      differences.push({ field, from: a ?? null, to: b ?? null });
    }
  }
  return differences;
}

function show(value: unknown): string {
  if (value === null || value === undefined) return "—";
  if (typeof value === "boolean") return value ? "on" : "off";
  const text = String(value);
  return text.length > 40 ? `${text.slice(0, 37)}...` : text;
}

export function renderDifferences(differences: Difference[]): string {
  if (differences.length === 0) return "No differences.";
  return differences
    .slice(0, 12)
    .map((d) => `• ${d.field}: ${show(d.from)} → ${show(d.to)}`)
    .join("\n");
}

/** A restore payload: whitelisted, validated, and never a secret. */
export function validateImport(raw: string): { ok: true; dna: Dna } | { ok: false; reason: string } {
  const text = raw.trim();
  if (text.length === 0) return { ok: false, reason: "nothing to import" };
  if (text.length > 4000) return { ok: false, reason: "payload too large" };
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { ok: false, reason: "not valid JSON" };
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return { ok: false, reason: "expected a JSON object" };
  }
  const source = parsed as Record<string, unknown>;
  // A wrapped export carries its payload under "dna"; accept both shapes.
  const candidate = source.dna && typeof source.dna === "object" ? (source.dna as Record<string, unknown>) : source;
  const known = Object.keys(candidate).filter((key) => (DNA_FIELDS as readonly string[]).includes(key));
  if (known.length === 0) return { ok: false, reason: "no supported setting found" };
  const unknown = Object.keys(candidate).filter((key) => !(DNA_FIELDS as readonly string[]).includes(key));
  if (unknown.length > 0) {
    return { ok: false, reason: `unsupported setting: ${unknown.slice(0, 3).join(", ")}` };
  }
  const dna = pickDna(candidate);
  for (const [field, value] of Object.entries(dna)) {
    if (typeof value === "string" && value.length > 2000) {
      return { ok: false, reason: `${field} is too long` };
    }
  }
  return { ok: true, dna };
}

export function exportDna(chatId: number, title: string, dna: Dna): string {
  return JSON.stringify(
    { schema: "itzgcm.dna.v1", chat_id: chatId, title, exported_at: new Date().toISOString(), dna },
    null,
    2,
  );
}

/** Maps a stored group configuration onto the DNA whitelist. */
export function dnaFromGroup(group: Record<string, unknown>): Dna {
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
    dry_run: group.dryRun,
  });
}

/** The stored snake_case field for a DNA field, for a validated restore. */
export const DNA_TO_COLUMN: Record<DnaField, string> = {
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
  dry_run: "dry_run",
};
