// AES-256-GCM invite encryption: real Web Crypto, real ciphertext, no mocks.
import { keyStatus, openInvite, sealInvite } from "./.bot.mjs";

let pass = 0, fail = 0;
function check(name, ok, extra) {
  if (ok) { pass += 1; console.log("  PASS " + name); }
  else { fail += 1; console.log("  FAIL " + name, extra ?? ""); }
}

function key(bytes) {
  return Buffer.from(Array.from({ length: 32 }, (_, index) => bytes + index)).toString("base64");
}

const config = { currentKey: key(1), currentVersion: "2", previousKeys: { "1": key(101) } };
const binding = { chatId: -1005771704485, ref: "iabc123def456" };
const link = "https://t.me/+SuperSecretInviteToken";

const sealed = await sealInvite(link, binding, config);
check("seal succeeds with a 32-byte key", sealed.ok && sealed.sealed !== null);
check("ciphertext is not the plaintext", sealed.sealed.ciphertext !== link && !sealed.sealed.ciphertext.includes("SuperSecret"));
check("iv is 12 bytes", Buffer.from(sealed.sealed.iv, "base64").length === 12);
check("key version recorded", sealed.sealed.keyVersion === "2");

const opened = await openInvite(sealed.sealed, binding, config);
check("round trip returns the link", opened.ok && opened.plaintext === link);

const tampered = { ...sealed.sealed, ciphertext: Buffer.from("tampered-data-here").toString("base64") };
check("tampering fails authentication", !(await openInvite(tampered, binding, config)).ok);

const moved = await openInvite(sealed.sealed, { chatId: -1009999999999, ref: binding.ref }, config);
check("ciphertext bound to its tenant", !moved.ok);

const renammed = await openInvite(sealed.sealed, { chatId: binding.chatId, ref: "idifferent" }, config);
check("ciphertext bound to its record", !renammed.ok);

// The record was sealed under version 2, so rotation to version 3 must still open it via the old key.
const rotated = await openInvite(sealed.sealed, binding, { currentKey: key(7), currentVersion: "3", previousKeys: { "2": key(1) } });
check("a previous key version still decrypts", rotated.ok && rotated.plaintext === link);

const missing = await openInvite({ ...sealed.sealed, keyVersion: "9" }, binding, config);
check("an unknown key version is refused", !missing.ok && missing.reason.includes("9"));

check("no key means unavailable", !keyStatus({}).available);
check("a short key is refused", !keyStatus({ currentKey: Buffer.from("short").toString("base64"), currentVersion: "1" }).available);
check("a valid key reports its version", keyStatus(config).available && keyStatus(config).version === "2");

console.log(`${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
