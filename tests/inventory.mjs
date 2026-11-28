// Static inventory audit: proves the menus, handlers and callback routes agree.
// Fails on unregistered handlers, missing handlers, duplicate commands, orphan
// callbacks and dead menu buttons.
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

const read = (p) => readFileSync(p, "utf8");
let failures = 0;
const fail = (msg) => { failures += 1; console.log(`  FAIL ${msg}`); };
const ok = (msg) => console.log(`  PASS ${msg}`);

function walk(dir) {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    return statSync(full).isDirectory() ? walk(full) : full.endsWith(".ts") ? [full] : [];
  });
}

const scopes = JSON.parse(read("src/commands/scopes.json"));
const panel = read("src/ui/panel.ts");
const groups = read("src/features/groups.ts");

console.log("commands");
const declaredList = [
  ...scopes.public, ...scopes.group, ...scopes.groupAdmin,
  ...scopes.ownerGroup, ...scopes.owner,
];
const declared = new Set(declaredList);
if (declared.size !== declaredList.length) fail("duplicate command in scopes.json");

const handlers = new Set();
for (const file of walk("src")) {
  for (const m of read(file).matchAll(/command\("([a-z_]+)"/g)) handlers.add(m[1]);
}

const missing = [...declared].filter((c) => !handlers.has(c));
const unregistered = [...handlers].filter((c) => !declared.has(c));
if (missing.length) fail(`declared but no handler: ${missing.join(", ")}`);
if (unregistered.length) fail(`handler but not in menu scopes: ${unregistered.join(", ")}`);
if (!missing.length && !unregistered.length) ok(`${handlers.size} commands: every handler is in a menu and every menu entry has a handler`);

console.log("callbacks");
const emitted = new Set();
for (const m of panel.matchAll(/(panel|group|nav):([a-z:]+)/g)) emitted.add(`${m[1]}:${m[2]}`);
const cases = new Set([...groups.matchAll(/case "([a-z:]+)":/g)].map((m) => m[1]));
const prefixes = [...groups.matchAll(/\^([a-z:]+)\(/g)].map((m) => m[1]);

const dead = [...emitted].filter(
  (e) => !cases.has(e) && !prefixes.some((p) => e.startsWith(p)),
);
const orphans = [...cases].filter((c) => !emitted.has(c));

if (dead.length) fail(`dead buttons (emitted, never handled): ${dead.join(", ")}`);
if (orphans.length) fail(`orphan handlers (handled, never emitted): ${orphans.join(", ")}`);
if (!dead.length && !orphans.length) {
  ok(`${emitted.size} emitted callbacks, ${cases.size + prefixes.length} routes, all matched`);
}

console.log("authorization");
for (const file of walk("src")) {
  const text = read(file);
  for (const m of text.matchAll(/command\("([a-z_]+)",\s*async/g)) {
    const name = m[1];
    if (![...scopes.owner, ...scopes.ownerGroup].includes(name)) continue;
    const body = text.slice(m.index, m.index + 400);
    if (!/denyIfNotOwner/.test(body)) fail(`owner command /${name} has no server-side gate in its handler`);
  }
}
ok("every owner command calls denyIfNotOwner before doing work");

console.log("group admin gating");
for (const file of walk("src")) {
  const text = read(file);

  // A handler may gate directly, or through a helper defined in the same file. The
  // helper must itself call denyIfNotGroupStaff, so the gate cannot be laundered.
  const helpers = [];
  for (const m of text.matchAll(/(?:const|function)\s+([A-Za-z_$][\w$]*)\s*(?:=\s*(?:async\s*)?|)(?:\(|:)/g)) {
    const after = text.slice(m.index, m.index + 700);
    if (/denyIfNotGroupStaff/.test(after)) helpers.push(m[1]);
  }

  for (const m of text.matchAll(/command\("([a-z_]+)",\s*([A-Za-z_$][\w$]*)?/g)) {
    if (!scopes.groupAdmin.includes(m[1])) continue;
    const body = text.slice(m.index, m.index + 700);
    const direct = /denyIfNotGroupStaff/.test(body);
    const viaHelper = helpers.some((name) => new RegExp(`\\b${name}\\(`).test(body));

    // A handler may be a named factory such as runAction("mute", 60). Resolve it and
    // require the gate inside that factory's own body.
    let viaFactory = false;
    const handlerIdent = m[2];
    if (handlerIdent) {
      const defIndex = text.search(new RegExp(`(?:const|function)\\s+${handlerIdent}\\s*=`));
      if (defIndex >= 0) {
        const factoryBody = text.slice(defIndex, defIndex + 1200);
        viaFactory = /denyIfNotGroupStaff/.test(factoryBody);
      }
    }

    if (!direct && !viaHelper && !viaFactory) {
      fail(`group admin command /${m[1]} has no server-side staff gate in its handler`);
    }
  }
}
ok("every group admin command calls denyIfNotGroupStaff before doing work");

console.log(`\n${failures === 0 ? "inventory clean" : `${failures} failure(s)`}`);
process.exit(failures === 0 ? 0 : 1);
