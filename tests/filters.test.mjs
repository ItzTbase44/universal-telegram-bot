// Phase 3 tests: URL parsing, regex safety, text matching, filter evaluation.
import {
  extractUrls, domainOf, domainMatches, isTelegramInvite, isTelegramLink, isExternalInvite,
} from "./.urls.mjs";
import { validateRegex, compileRegex, safeTest, REGEX_LIMITS } from "./.regex.mjs";
import { containsKeyword, detectContact, normalize } from "./.text.mjs";
import { evaluateContent, dedupeFindings } from "./.engine.mjs";

let pass = 0, fail = 0;
const check = (n, c, d = "") => { if (c) { pass++; console.log(`  PASS ${n}`); } else { fail++; console.log(`  FAIL ${n} ${d}`); } };

const policy = (over = {}) => ({
  filterMode: "dry", linkPolicy: "allow", blockInvites: false, blockContacts: false,
  blockForwards: false, maxLinks: 3, blockStickers: false, blockGifs: false,
  blockDocuments: false, blockPhotos: false, blockVideos: false, ...over,
});
const signal = (over = {}) => ({ text: "", hasForward: false, media: "none", hasContactCard: false, ...over });
const rule = (id, kind, pattern, enabled = true) => ({ id, kind, pattern, flags: "i", enabled });

console.log("url extraction");
check("scheme url", extractUrls("see https://Example.com/a?b=1").length === 1);
check("www url", extractUrls("go to www.test.org now").length === 1);
check("bare domain", extractUrls("visit shop.example.com today").length === 1);
check("t.me link", extractUrls("join t.me/somechannel").length === 1);
check("no url in plain text", extractUrls("hello there friend").length === 0);
check("trailing punctuation stripped", extractUrls("at https://a.com.")[0].endsWith("a.com"));
check("duplicates collapsed", extractUrls("https://a.com and https://a.com").length === 1);

console.log("domains");
check("host extraction", domainOf("https://www.Sub.Example.com:8080/x") === "sub.example.com");
check("bare host", domainOf("example.com/path") === "example.com");
check("no dot means null", domainOf("localhost") === null);
check("subdomain matches", domainMatches("a.example.com", "example.com"));
check("exact matches", domainMatches("example.com", "example.com"));
check("lookalike does not match", !domainMatches("notexample.com", "example.com"));
check("suffix lookalike does not match", !domainMatches("example.com.evil.net", "example.com"));

console.log("invites");
check("joinchat is an invite", isTelegramInvite("t.me/joinchat/ABC123"));
check("plus link is an invite", isTelegramInvite("t.me/+ABC123"));
check("public channel is not an invite", !isTelegramInvite("t.me/somechannel"));
check("public channel is a telegram link", isTelegramLink("t.me/somechannel"));
check("discord invite", isExternalInvite("discord.gg/abcd"));
check("whatsapp invite", isExternalInvite("chat.whatsapp.com/abcd"));
check("ordinary site is not an invite", !isExternalInvite("example.com"));

console.log("regex safety");
check("safe pattern accepted", validateRegex("^hello\\s+world$").ok);
check("backreference rejected", !validateRegex("(a)\\1").ok);
check("nested quantifier rejected", !validateRegex("(a+)+$").ok);
check("star on group rejected", !validateRegex("(.*)*").ok);
check("quantified alternation rejected", !validateRegex("(a|aa)+").ok);
check("lookbehind rejected", !validateRegex("(?<=x)y").ok);
check("overlong pattern rejected", !validateRegex("a".repeat(REGEX_LIMITS.MAX_PATTERN_LENGTH + 1)).ok);
check("bad flag rejected", !validateRegex("abc", "g").ok);
check("invalid syntax rejected", !validateRegex("(unclosed").ok);
check("empty rejected", !validateRegex("").ok);
check("catastrophic pattern is never compiled", compileRegex("(a+)+$") === null);

// The real security property: a pattern that would hang a naive engine is refused,
// and a huge input is truncated before any pattern runs.
{
  const evil = "a".repeat(50000) + "!";
  const compiled = compileRegex("(a+)+$");
  check("no compiled object exists for the evil pattern", compiled === null);
  const safe = compileRegex("^a+$");
  const started = Date.now();
  safeTest(safe, evil);
  check("bounded execution returns quickly", Date.now() - started < 250, `${Date.now() - started}ms`);
}
{
  const first = compileRegex("^x+$");
  const second = compileRegex("^x+$");
  check("compiled regex is cached", first === second);
}

console.log("text");
check("normalize strips zero width", normalize("he\u200Bllo  there") === "hello there");
check("keyword word boundary", containsKeyword("this is a class", "ass") === false);
check("keyword matches whole word", containsKeyword("you ass", "ass") === true);
check("non latin keyword substring", containsKeyword("এটি স্প্যাম বার্তা", "স্প্যাম") === true);
{
  const hits = detectContact("mail me at a.b@example.com");
  check("email detected", hits.some((h) => h.kind === "email"));
  check("contact hash is not the value", !JSON.stringify(hits).includes("example.com"));
}
check("phone with separators", detectContact("call +1 555 123 4567").some((h) => h.kind === "phone"));
check("short number is not a phone", detectContact("order 12345").length === 0);

console.log("evaluation");
{
  check("off mode returns nothing", evaluateContent(signal({ text: "https://x.com" }), policy({ filterMode: "off" }), []).length === 0);
  check("clean message returns nothing", evaluateContent(signal({ text: "good morning" }), policy(), []).length === 0);
}
{
  const f = evaluateContent(signal({ text: "https://x.com" }), policy({ linkPolicy: "deny" }), []);
  check("deny policy flags a link", f.some((x) => x.ruleKind === "link"));
}
{
  const rules = [rule("d1", "domain_allow", "example.com")];
  const bad = evaluateContent(signal({ text: "https://evil.net" }), policy({ linkPolicy: "allowlist" }), rules);
  const good = evaluateContent(signal({ text: "https://a.example.com" }), policy({ linkPolicy: "allowlist" }), rules);
  check("allowlist blocks an unlisted domain", bad.some((x) => x.ruleKind === "domain_not_allowed"));
  check("allowlist permits a listed domain", !good.some((x) => x.ruleKind === "domain_not_allowed"));
}
{
  const rules = [rule("d2", "domain_deny", "spam.example.com")];
  const f = evaluateContent(signal({ text: "https://spam.example.com/x" }), policy(), rules);
  check("denied domain carries the rule id", f.find((x) => x.ruleKind === "domain_deny")?.ruleId === "d2");
}
{
  const f = evaluateContent(signal({ text: "join t.me/+abc" }), policy({ blockInvites: true }), []);
  check("invite blocked when enabled", f.some((x) => x.ruleKind === "invite"));
  const g = evaluateContent(signal({ text: "join t.me/+abc" }), policy({ blockInvites: false }), []);
  check("invite allowed when disabled", !g.some((x) => x.ruleKind === "invite"));
}
{
  const rules = [rule("k1", "keyword_deny", "casino")];
  check("blocked keyword fires", evaluateContent(signal({ text: "best casino deals" }), policy(), rules).some((x) => x.ruleKind === "keyword_deny"));
  const exempt = [rule("k1", "keyword_deny", "casino"), rule("k2", "keyword_allow", "approved")];
  check("allow keyword exempts the message", !evaluateContent(signal({ text: "approved casino" }), policy(), exempt).some((x) => x.ruleKind === "keyword_deny"));
}
{
  const rules = [rule("r1", "regex", "^\\d{3}-\\d{4}$")];
  check("regex rule matches", evaluateContent(signal({ text: "555-1234" }), policy(), rules).some((x) => x.ruleKind === "regex"));
  const evil = [rule("r2", "regex", "(a+)+$")];
  check("unsafe regex rule is skipped, not executed", !evaluateContent(signal({ text: "aaaaaaaaaaaaaaaaaaaa!" }), policy(), evil).some((x) => x.ruleKind === "regex"));
}
{
  check("contact info flagged", evaluateContent(signal({ text: "call 5551234567" }), policy({ blockContacts: true }), []).some((x) => x.ruleKind === "contact"));
  check("contact card flagged", evaluateContent(signal({ hasContactCard: true }), policy({ blockContacts: true }), []).some((x) => x.ruleKind === "contact"));
}
{
  check("forward flagged", evaluateContent(signal({ text: "hi", hasForward: true }), policy({ blockForwards: true }), []).some((x) => x.ruleKind === "forward"));
  check("sticker flagged", evaluateContent(signal({ media: "sticker" }), policy({ blockStickers: true }), []).some((x) => x.ruleKind === "media"));
  check("photo allowed when not blocked", !evaluateContent(signal({ media: "photo" }), policy(), []).some((x) => x.ruleKind === "media"));
}
{
  const many = "https://a.com https://b.com https://c.com https://d.com";
  check("too many links flagged", evaluateContent(signal({ text: many }), policy({ maxLinks: 2 }), []).some((x) => x.ruleKind === "max_links"));
}

console.log("dedupe");
{
  const deduped = dedupeFindings([
    { ruleKind: "link", ruleId: null, score: 1, detail: "" },
    { ruleKind: "link", ruleId: null, score: 5, detail: "" },
    { ruleKind: "invite", ruleId: null, score: 2, detail: "" },
  ]);
  check("one finding per kind", deduped.length === 2, String(deduped.length));
  check("highest score kept", deduped.find((f) => f.ruleKind === "link")?.score === 5);
}

console.log("concurrency");
{
  // Many groups evaluating at once must not share compiled state incorrectly.
  const rules = [rule("c1", "keyword_deny", "spam")];
  const results = [];
  for (let i = 0; i < 200; i += 1) {
    results.push(evaluateContent(signal({ text: i % 2 === 0 ? "spam" : "ok" }), policy(), rules).length);
  }
  check("alternating inputs give alternating results",
    results.every((r, i) => (i % 2 === 0 ? r === 1 : r === 0)));
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
