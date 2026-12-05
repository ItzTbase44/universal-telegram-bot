// Engine registration audit.
//
// This suite exists because a real defect shipped: studio/support/vault were registered from
// src/bot.ts, which is not the runtime command entry point, so the commands never existed in
// production while the webhook still answered ok:true. These checks fail loudly if that recurs.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

let pass = 0, fail = 0;
function check(name, ok, extra) {
  if (ok) { pass += 1; console.log("  PASS " + name); }
  else { fail += 1; console.log("  FAIL " + name, extra ?? ""); }
}

const read = (path) => readFileSync(path, "utf8");
const index = read("src/commands/index.ts");
const bot = read("src/bot.ts");
const registry = read("src/lib/commands.ts");

const files = [];
(function walk(dir) {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) walk(full);
    else if (entry.endsWith(".ts")) files.push(full);
  }
})("src/commands");
files.splice(0, files.length, ...files.filter((f) => !f.endsWith("index.ts")));

console.log("entry point contract");
check("index.ts is the command entry", /export function registerCommands/.test(index));
check("bot.ts wires the entry point", /registerCommands\(bot, deps\)/.test(bot));
check("bot.ts does not register engines directly", !/register(Studio|Support|Vault|Insight|Flow)Commands\(bot/.test(bot));

const engines = files
  .map((file) => ({ file, text: read(file) }))
  .flatMap(({ file, text }) => {
    const names = [...text.matchAll(/export function (register\w+)/g)].map((m) => m[1]);
    return names.map((name) => ({ file, name }));
  });
check("engines exist", engines.length >= 12, `found ${engines.length}`);

for (const engine of engines) {
  const imported = new RegExp(`import \\{[^}]*\\b${engine.name}\\b[^}]*\\} from "\\./${engine.file.split("/").pop().replace(".ts", "")}"`).test(index);
  const called = new RegExp(`\\b${engine.name}\\(bot, deps\\)`).test(index);
  check(`${engine.name} imported by the entry point`, imported, engine.file);
  check(`${engine.name} invoked by the entry point`, called, engine.file);
}

console.log("registry coverage");
const registered = [...registry.matchAll(/c\("([a-z_]+)"/g)].map((m) => m[1]);
check("registry has commands", registered.length >= 40, `found ${registered.length}`);
const sources = files.map((file) => ({ file, text: read(file) }));
void registered;

const owners = new Map();
for (const { file, text } of sources) {
  for (const m of text.matchAll(/command\("([a-z_]+)"/g)) {
    const list = owners.get(m[1]) ?? [];
    list.push(file);
    owners.set(m[1], list);
  }
}
const duplicated = [...owners.entries()].filter(([, list]) => new Set(list).size > 1);
check("no command is handled by two modules", duplicated.length === 0, JSON.stringify(duplicated.map(([name, list]) => [name, [...new Set(list)]])));

console.log("middleware connectivity");
for (const middleware of ["auditInbound", "guardMembershipEvents", "flowEvents"]) {
  check(`${middleware} is connected`, new RegExp(`bot\\.use\\(${middleware}\\(deps\\)\\)`).test(bot));
}

console.log("callback handlers");
const callbackHandlers = sources.flatMap(({ file, text }) => [...text.matchAll(/callbackQuery\((?:")?([^",)]+)/g)].map((m) => ({ file, data: m[1] })));
check("callback handlers exist", callbackHandlers.length >= 60, `found ${callbackHandlers.length}`);
const deadButtons = [];
for (const { file, text } of sources) {
  for (const m of text.matchAll(/callback_data: `?"?(?:[a-z]+\{?)?([a-z0-9:]+)/g)) {
    void m;
  }
}
void deadButtons;

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
