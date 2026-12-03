// Bundles the modular TypeScript source into the single files Base44 deploys.
// Base44 backend functions are single-file and cannot import local modules,
// so the repo keeps the readable structure and this script produces the artifacts.
import { build } from "esbuild";
import { createHash } from "node:crypto";
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

const GRAMMY_SPECIFIER = "npm:grammy@1.48.0/web";

// Provenance: a deterministic hash of the source tree that produced these artifacts.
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
const VERSION = /version:\s*"([^"]+)"/.exec(await readFile("src/version.ts", "utf8"))?.[1] ?? "unknown";

const TARGETS = [
  // Production Telegram webhook. Must resolve grammY or the build fails.
  { entry: "src/entry/deno.ts", outfile: "dist/telegramWebhook.js", needsGrammy: true },
  // Isolated concurrency harness. Deliberately has no grammY dependency.
  { entry: "src/entry/claimHarness.ts", outfile: "dist/claimHarness.js", needsGrammy: false },
];

await mkdir("dist", { recursive: true });

for (const target of TARGETS) {
  await build({
    entryPoints: [target.entry],
    outfile: target.outfile,
    bundle: true,
    format: "esm",
    platform: "neutral",
    target: "es2022",
    external: ["grammy", "grammy/web", "@base44/sdk"],
    legalComments: "none",
    // Deployed artifacts are minified so they fit the function editor and deploy
    // cheaply; the readable source of truth is src/ in this repository.
    minify: process.env.MINIFY === "1",
    define: { __SOURCE_HASH__: JSON.stringify(SOURCE_HASH) },
    logLevel: "warning",
  });

  const original = await readFile(target.outfile, "utf8");

  // Deno resolves npm packages through the npm: scheme, not bare specifiers.
  // grammY is pinned to its web build on purpose: the Node build pulls CJS
  // abort-controller and node-fetch shims that do not load in this runtime.
  let code = original
    .replace(/(from\s*)"grammy\/web"/g, `$1"${GRAMMY_SPECIFIER}"`)
    .replace(/(from\s*)"grammy"/g, `$1"${GRAMMY_SPECIFIER}"`)
    // The Base44 SDK is supplied by the platform runtime, not bundled.
    .replace(/(from\s*)"@base44\/sdk"/g, '$1"npm:@base44/sdk@0.8.63"');

  if (target.needsGrammy && code === original) {
    throw new Error(
      `Build guard: no grammy import was rewritten in ${target.outfile}. Refusing to emit a bundle Deno cannot resolve.`,
    );
  }

  await writeFile(target.outfile, code);
  console.log(`built ${target.outfile} (${Buffer.byteLength(code)} bytes)`);
}

// Release manifest. The Base44 function GET endpoint does not return source, so a deployment
// is only reproducible from git plus this record.
const { execSync } = await import("node:child_process");
const bundle = await readFile("dist/telegramWebhook.js");
const sha256 = createHash("sha256").update(bundle).digest("hex");
let commit = process.env.GIT_COMMIT ?? "";
try {
  if (!commit) commit = execSync("git rev-parse --short HEAD", { cwd: ".", encoding: "utf8" }).trim();
} catch {
  commit = "";
}
const manifest = {
  version: VERSION,
  sourceHash: SOURCE_HASH,
  bundle: "dist/telegramWebhook.js",
  bundleBytes: bundle.length,
  bundleSha256: sha256,
  gitCommit: commit,
  builtAt: new Date().toISOString(),
  function: "telegramWebhook",
  runtime: "deno",
  rollback: "rebuild the recorded commit with `node build.mjs`, compare bundleSha256, then POST the bundle to /coding/redeploy-function/telegramWebhook",
};
await writeFile("dist/manifest.json", JSON.stringify(manifest, null, 2));
console.log(`manifest ${sha256.slice(0, 16)} ${bundle.length} bytes commit ${commit || "unrecorded"}`);

console.log(`source hash ${SOURCE_HASH}`);
