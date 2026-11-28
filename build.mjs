// Bundles the modular TypeScript source into the single file Base44 deploys.
// Base44 backend functions are single-file and cannot import local modules,
// so the repo keeps the readable structure and this script produces the artifact.
import { build } from "esbuild";
import { createHash } from "node:crypto";
import { readdir } from "node:fs/promises";
import { join } from "node:path";
import { mkdir, readFile, writeFile } from "node:fs/promises";

const GRAMMY_SPECIFIER = "npm:grammy@1.48.0/web";
const OUTFILE = "dist/telegramWebhook.js";

// Provenance: a deterministic hash of the source tree that produced this artifact.
// The deployed function reports it, so "deployed equals committed source" is checkable.
async function walk(dir) {
  const found = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) found.push(...(await walk(full)));
    else found.push(full);
  }
  return found;
}

const hash = createHash("sha256");
for (const file of [...(await walk("src")).sort(), "build.mjs"]) {
  hash.update(file);
  hash.update(await readFile(file));
}
const SOURCE_HASH = hash.digest("hex").slice(0, 16);

await mkdir("dist", { recursive: true });

await build({
  entryPoints: ["src/entry/deno.ts"],
  outfile: OUTFILE,
  bundle: true,
  format: "esm",
  platform: "neutral",
  target: "es2022",
  external: ["grammy", "grammy/web", "@base44/sdk"],
  legalComments: "none",
  // The deployed artifact is minified so it fits the function editor and deploys
  // cheaply; the readable source of truth is src/ in this repository.
  minify: process.env.MINIFY === "1",
  define: { __SOURCE_HASH__: JSON.stringify(SOURCE_HASH) },
  logLevel: "warning",
});

let code = await readFile(OUTFILE, "utf8");
const before = code;

// Deno resolves npm packages through the npm: scheme, not bare specifiers.
// grammY is pinned to its web build on purpose: the Node build pulls CJS
// abort-controller and node-fetch shims that do not load in this runtime.
code = code.replace(/(from\s*)"grammy\/web"/g, `$1"${GRAMMY_SPECIFIER}"`);
code = code.replace(/(from\s*)"grammy"/g, `$1"${GRAMMY_SPECIFIER}"`);

// The Base44 SDK is supplied by the platform runtime, not bundled.
code = code.replace(/(from\s*)"@base44\/sdk"/g, '$1"npm:@base44/sdk@0.8.63"');

if (code === before) {
  throw new Error("Build guard: no grammy import was rewritten. Refusing to emit a bundle Deno cannot resolve.");
}

await writeFile(OUTFILE, code);
console.log(`built ${OUTFILE} (${Buffer.byteLength(code)} bytes)`);
