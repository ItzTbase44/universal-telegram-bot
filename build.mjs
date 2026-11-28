// Bundles the modular TypeScript source into the single file Base44 deploys.
// Base44 backend functions are single-file and cannot import local modules,
// so the repo keeps the readable structure and this script produces the artifact.
import { build } from "esbuild";
import { mkdir, readFile, writeFile } from "node:fs/promises";

const GRAMMY_SPECIFIER = "npm:grammy@1.48.0";
const OUTFILE = "dist/telegramWebhook.js";

await mkdir("dist", { recursive: true });

await build({
  entryPoints: ["src/entry/deno.ts"],
  outfile: OUTFILE,
  bundle: true,
  format: "esm",
  platform: "neutral",
  target: "es2022",
  external: ["grammy"],
  legalComments: "none",
  logLevel: "warning",
});

let code = await readFile(OUTFILE, "utf8");
const before = code;

// Deno resolves npm packages through the npm: scheme, not bare specifiers.
code = code.replace(/(from\s*)"grammy"/g, `$1"${GRAMMY_SPECIFIER}"`);
code = code.replace(/(from\s*)"grammy\/([^"]+)"/g, `$1"${GRAMMY_SPECIFIER}/$2"`);

if (code === before) {
  throw new Error("Build guard: no grammy import was rewritten. Refusing to emit a bundle Deno cannot resolve.");
}

await writeFile(OUTFILE, code);
console.log(`built ${OUTFILE} (${Buffer.byteLength(code)} bytes)`);
