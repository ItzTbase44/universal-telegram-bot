// Secure invite-link storage: AES-256-GCM with a key that never leaves the secret store.
//
// The key is read from the backend secret INVITE_ENCRYPTION_KEY (base64, 32 bytes). A second secret
// INVITE_ENCRYPTION_KEY_V<n> allows rotation: old records keep their version and stay decryptable
// while new records use the current one. With no key configured the module reports unavailable and
// the caller keeps the existing show-once behaviour rather than persisting anything in plaintext.

/** The local Deno shim does not declare CryptoKey, so reuse the exact type the platform returns. */
type AesKey = Awaited<ReturnType<typeof crypto.subtle.importKey>>;

export interface InviteRecord {
  chatId: number;
  ref: string;
  name: string;
  ciphertext: string;
  iv: string;
  keyVersion: string;
  createdBy: number;
  createdAt: string;
  approvalPolicy: string;
  status: "ACTIVE" | "REVOKED";
}

export interface InviteLinkClient {
  filter(query: Record<string, unknown>, options?: { limit?: number; sort?: string }): Promise<{ items?: Array<Record<string, unknown>> }>;
  create(data: Record<string, unknown>): Promise<Record<string, unknown>>;
  update(id: string, data: Record<string, unknown>): Promise<Record<string, unknown>>;
}

export interface CryptoEnv {
  currentKey?: string;
  currentVersion?: string;
  previousKeys?: Record<string, string>;
}

function env(): CryptoEnv {
  const read = (name: string): string | undefined => {
    try {
      const store = (globalThis as { Deno?: { env: { get(key: string): string | undefined } } }).Deno?.env;
      return store?.get(name);
    } catch {
      return undefined;
    }
  };
  const previousKeys: Record<string, string> = {};
  for (let version = 1; version <= 5; version += 1) {
    const value = read(`INVITE_ENCRYPTION_KEY_V${version}`);
    if (value) previousKeys[String(version)] = value;
  }
  return { currentKey: read("INVITE_ENCRYPTION_KEY"), currentVersion: read("INVITE_ENCRYPTION_KEY_VERSION") ?? "1", previousKeys };
}

function base64ToBytes(value: string): Uint8Array {
  const binary = atob(value.trim());
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return bytes;
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

/** A key is usable only when it decodes to exactly 32 bytes: AES-256 or nothing. */
export function keyStatus(config: CryptoEnv = env()): { available: boolean; version: string; reason: string } {
  if (!config.currentKey) {
    return { available: false, version: "", reason: "INVITE_ENCRYPTION_KEY is not configured" };
  }
  try {
    const bytes = base64ToBytes(config.currentKey);
    if (bytes.length !== 32) return { available: false, version: "", reason: "the configured key is not 32 bytes" };
  } catch {
    return { available: false, version: "", reason: "the configured key is not valid base64" };
  }
  return { available: true, version: config.currentVersion ?? "1", reason: "" };
}

async function importKey(raw: string): Promise<AesKey> {
  return crypto.subtle.importKey("raw", base64ToBytes(raw), { name: "AES-GCM" }, false, ["encrypt", "decrypt"]);
}

/**
 * The additional authenticated data binds a ciphertext to its tenant and record, so a ciphertext
 * copied into another community's row fails authentication instead of decrypting.
 */
function aad(chatId: number, ref: string): Uint8Array {
  return new TextEncoder().encode(`nexus-invite|${chatId}|${ref}`);
}

export interface SealedInvite {
  ciphertext: string;
  iv: string;
  keyVersion: string;
}

export async function sealInvite(
  plaintext: string,
  binding: { chatId: number; ref: string },
  config: CryptoEnv = env(),
): Promise<{ ok: boolean; sealed: SealedInvite | null; reason: string }> {
  const status = keyStatus(config);
  if (!status.available) return { ok: false, sealed: null, reason: status.reason };
  try {
    const key = await importKey(config.currentKey!);
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const encrypted = await crypto.subtle.encrypt(
      { name: "AES-GCM", iv, additionalData: aad(binding.chatId, binding.ref), tagLength: 128 },
      key,
      new TextEncoder().encode(plaintext),
    );
    return {
      ok: true,
      sealed: { ciphertext: bytesToBase64(new Uint8Array(encrypted)), iv: bytesToBase64(iv), keyVersion: status.version },
      reason: "",
    };
  } catch (error) {
    return { ok: false, sealed: null, reason: `encryption failed: ${String(error).slice(0, 80)}` };
  }
}

export async function openInvite(
  sealed: { ciphertext: string; iv: string; keyVersion: string },
  binding: { chatId: number; ref: string },
  config: CryptoEnv = env(),
): Promise<{ ok: boolean; plaintext: string; reason: string }> {
  const raw = sealed.keyVersion === (config.currentVersion ?? "1")
    ? config.currentKey
    : config.previousKeys?.[sealed.keyVersion];
  if (!raw) return { ok: false, plaintext: "", reason: `key version ${sealed.keyVersion} is not available` };
  try {
    const key = await importKey(raw);
    const decrypted = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: base64ToBytes(sealed.iv), additionalData: aad(binding.chatId, binding.ref), tagLength: 128 },
      key,
      base64ToBytes(sealed.ciphertext),
    );
    return { ok: true, plaintext: new TextDecoder().decode(decrypted), reason: "" };
  } catch {
    // Authentication failure covers tampering, a wrong key and a ciphertext moved to another row.
    return { ok: false, plaintext: "", reason: "authentication failed" };
  }
}

/** An opaque reference: it carries no chat id, no name and no link material. */
export function makeInviteRef(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(9));
  return `i${bytesToBase64(bytes).replace(/[^A-Za-z0-9]/g, "").slice(0, 12).toLowerCase()}`;
}

export function mapInvite(row: Record<string, unknown>): InviteRecord {
  return {
    chatId: Number(row.chat_id ?? 0),
    ref: String(row.ref ?? ""),
    name: String(row.name ?? ""),
    ciphertext: String(row.ciphertext ?? ""),
    iv: String(row.iv ?? ""),
    keyVersion: String(row.key_version ?? "1"),
    createdBy: Number(row.created_by ?? 0),
    createdAt: String(row.created_at ?? ""),
    approvalPolicy: String(row.approval_policy ?? "manual"),
    status: String(row.status ?? "ACTIVE") === "REVOKED" ? "REVOKED" : "ACTIVE",
  };
}

/** Stores a sealed invite. Returns the opaque reference, never the link. */
export async function storeInvite(
  client: InviteLinkClient | undefined,
  input: { chatId: number; name: string; link: string; createdBy: number; approvalPolicy?: string },
): Promise<{ ok: boolean; ref: string; reason: string }> {
  if (!client) return { ok: false, ref: "", reason: "the invite store is unavailable" };
  const ref = makeInviteRef();
  const sealed = await sealInvite(input.link, { chatId: input.chatId, ref });
  if (!sealed.ok || !sealed.sealed) return { ok: false, ref: "", reason: sealed.reason };
  try {
    await client.create({
      chat_id: input.chatId,
      ref,
      name: input.name.slice(0, 60),
      ciphertext: sealed.sealed.ciphertext,
      iv: sealed.sealed.iv,
      key_version: sealed.sealed.keyVersion,
      created_by: input.createdBy,
      created_at: new Date().toISOString(),
      approval_policy: input.approvalPolicy ?? "manual",
      status: "ACTIVE",
    });
    return { ok: true, ref, reason: "" };
  } catch {
    return { ok: false, ref: "", reason: "the invite could not be stored" };
  }
}

export async function loadInvite(client: InviteLinkClient | undefined, ref: string): Promise<InviteRecord | null> {
  if (!client) return null;
  try {
    const page = await client.filter({ ref }, { limit: 1 });
    const row = (page.items ?? [])[0];
    return row ? mapInvite(row) : null;
  } catch {
    return null;
  }
}

/** Decrypts for an authorized administrator in the owning community only. */
export async function revealInvite(
  client: InviteLinkClient | undefined,
  ref: string,
  tenantChatId: number,
): Promise<{ ok: boolean; link: string; reason: string }> {
  const record = await loadInvite(client, ref);
  if (!record) return { ok: false, link: "", reason: "no such invite record" };
  if (record.chatId !== tenantChatId) return { ok: false, link: "", reason: "that invite belongs to another community" };
  if (record.status === "REVOKED") return { ok: false, link: "", reason: "that invite has been revoked" };
  const opened = await openInvite(record, { chatId: record.chatId, ref: record.ref });
  return { ok: opened.ok, link: opened.plaintext, reason: opened.reason };
}

export async function revokeInvite(
  client: InviteLinkClient | undefined,
  ref: string,
  tenantChatId: number,
  actorId: number,
): Promise<{ ok: boolean; reason: string }> {
  if (!client) return { ok: false, reason: "the invite store is unavailable" };
  const record = await loadInvite(client, ref);
  if (!record) return { ok: false, reason: "no such invite record" };
  if (record.chatId !== tenantChatId) return { ok: false, reason: "that invite belongs to another community" };
  try {
    const page = await client.filter({ ref }, { limit: 1 });
    const id = String((page.items ?? [])[0]?.id ?? "");
    if (!id) return { ok: false, reason: "no such invite record" };
    await client.update(id, { status: "REVOKED", revoked_at: new Date().toISOString(), revoked_by: actorId });
    return { ok: true, reason: "" };
  } catch {
    return { ok: false, reason: "the invite could not be revoked" };
  }
}
