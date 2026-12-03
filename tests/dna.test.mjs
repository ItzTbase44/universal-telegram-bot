import { pickDna, parseDna, compareDna, renderDifferences, validateImport, exportDna, DNA_FIELDS } from "./.dna.mjs";

let pass = 0, fail = 0;
const check = (n, c, d = "") => { if (c) { pass++; console.log(`  PASS ${n}`); } else { fail++; console.log(`  FAIL ${n} ${d}`); } };

// --- whitelist ---------------------------------------------------------------
const picked = pickDna({ language: "ar", rules_text: "r", bot_token: "SECRET", invite_link: "https://t.me/+x", member_list: [1, 2] });
check("keeps a supported setting", picked.language === "ar");
check("drops a token", picked.bot_token === undefined);
check("drops an invite link", picked.invite_link === undefined);
check("drops member data", picked.member_list === undefined);
check("every field is in the whitelist", Object.keys(picked).every((k) => DNA_FIELDS.includes(k)));

// --- parse -------------------------------------------------------------------
check("parses stored json", parseDna('{"language":"bn"}').language === "bn");
check("rejects junk", parseDna("not json") === null);
check("rejects empty", parseDna("") === null);
check("strips a secret from stored json", parseDna('{"language":"en","bot_token":"x"}').bot_token === undefined);

// --- compare -----------------------------------------------------------------
const a = { language: "en", welcome_enabled: false, warn_limit: 3 };
const b = { language: "ar", welcome_enabled: false, warn_limit: 5 };
const diff = compareDna(a, b);
check("finds two changes", diff.length === 2);
check("names the language change", diff.some((d) => d.field === "language" && d.from === "en" && d.to === "ar"));
check("ignores an unchanged field", diff.every((d) => d.field !== "welcome_enabled"));
check("identical snapshots compare clean", compareDna(a, a).length === 0);
check("differences render with an arrow", renderDifferences(diff).includes("→"));
check("no differences says so", renderDifferences([]) === "No differences.");

// --- import ------------------------------------------------------------------
check("accepts a bare object", validateImport('{"language":"ar"}').ok === true);
check("accepts a wrapped export", validateImport(JSON.stringify({ schema: "itzgcm.dna.v1", dna: { language: "bn" } })).ok === true);
check("rejects invalid json", validateImport("{oops").ok === false);
check("rejects an array", validateImport("[1,2]").ok === false);
check("rejects nothing useful", validateImport('{"nope":1}').ok === false);
check("rejects a secret field", validateImport('{"language":"en","bot_token":"x"}').ok === false);
check("rejects an oversized value", validateImport(JSON.stringify({ rules_text: "x".repeat(2500) })).ok === false);
check("rejects an oversized payload", validateImport(JSON.stringify({ rules_text: "x".repeat(5000) })).ok === false);
check("rejects empty input", validateImport("   ").ok === false);

// --- export ------------------------------------------------------------------
const exported = exportDna(-100, "adda group", { language: "ar" });
const parsed = JSON.parse(exported);
check("export is valid json", parsed.schema === "itzgcm.dna.v1");
check("export names the community", parsed.chat_id === -100);
check("export carries settings", parsed.dna.language === "ar");
check("export round-trips through import", validateImport(exported).ok === true);
check("export never includes a secret", !/token|secret|hash/i.test(exported));

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
