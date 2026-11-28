// Unit tests for pure anti-spam detection and the permission model.
// Run: npx esbuild src/modules/antispam/detectors.ts --bundle --format=esm --platform=node --outfile=tests/.detectors.mjs && node tests/antispam.test.mjs
import {
  DEFAULT_SPAM_POLICY, DetectionState, evaluate, strongest,
  textHash, countEmojis, maxPunctuationRun, countMentions, keyFor,
} from "./.detectors.mjs";

let pass = 0, fail = 0;
const check = (name, cond, detail = "") => {
  if (cond) { pass += 1; console.log(`  PASS ${name}`); }
  else { fail += 1; console.log(`  FAIL ${name} ${detail}`); }
};

const P = { ...DEFAULT_SPAM_POLICY };
const T0 = 1_700_000_000_000;
const sig = (text, at = T0, extra = {}) => ({
  chatId: -100, userId: 7, messageId: 1, text,
  mentionCount: 0, joinedAt: null, at, ...extra,
});

console.log("text helpers");
check("emoji counting", countEmojis("hi 😀😀") === 2, String(countEmojis("hi 😀😀")));
check("punctuation run", maxPunctuationRun("ok!!!!") === 4, String(maxPunctuationRun("ok!!!!")));
check("punctuation run of mixed chars is 1", maxPunctuationRun("!?.,") === 1);
check("mention counting", countMentions("@alice and @bob_2") === 2, String(countMentions("@alice and @bob_2")));
check("hash is stable", textHash("hello") === textHash("hello"));
check("hash differs", textHash("hello") !== textHash("hellp"));

console.log("clean messages");
{
  const state = new DetectionState();
  const f = evaluate(sig("good morning everyone"), P, state);
  check("ordinary message produces no finding", f.length === 0, JSON.stringify(f));
}

console.log("flood");
{
  const state = new DetectionState();
  let last = [];
  for (let i = 0; i < P.floodMaxMessages + 1; i += 1) {
    last = evaluate(sig(`message ${i}`), P, state);
  }
  check("burst past threshold is a flood", last.some((f) => f.rule === "flood"), JSON.stringify(last));
  check("flood score is the overshoot", last.find((f) => f.rule === "flood")?.score === 1);
}
{
  const state = new DetectionState();
  for (let i = 0; i < P.floodMaxMessages + 1; i += 1) evaluate(sig(`m${i}`), P, state);
  const later = evaluate(sig("much later", T0 + 30_000), P, state);
  check("window expiry clears the flood", !later.some((f) => f.rule === "flood"));
}

console.log("duplicates");
{
  const state = new DetectionState();
  let last = [];
  for (let i = 0; i < P.duplicateMaxRepeats + 1; i += 1) {
    last = evaluate(sig("buy now"), P, state);
  }
  check("repeated text is a duplicate", last.some((f) => f.rule === "duplicate"), JSON.stringify(last));
}
{
  const state = new DetectionState();
  for (let i = 0; i < 3; i += 1) evaluate(sig("buy now"), P, state);
  const other = evaluate(sig("something else"), P, state);
  check("different text is not a duplicate", !other.some((f) => f.rule === "duplicate"));
}

console.log("thresholds");
{
  const state = new DetectionState();
  const many = "@alice1 @bob_22 @carol33 @dave444 @erin555 @frank666";
  const f = evaluate(sig(many), P, state);
  check("excess mentions detected", f.some((x) => x.rule === "mentions"), JSON.stringify(f));
}
{
  const state = new DetectionState();
  const f = evaluate(sig("😀".repeat(P.maxEmojis + 1)), P, state);
  check("excess emojis detected", f.some((x) => x.rule === "emojis"), JSON.stringify(f));
}
{
  const state = new DetectionState();
  const f = evaluate(sig("!" + "!".repeat(P.maxPunctuationRun)), P, state);
  check("excess punctuation detected", f.some((x) => x.rule === "punctuation"), JSON.stringify(f));
}
{
  const state = new DetectionState();
  const f = evaluate(sig("x".repeat(P.maxChars + 1)), P, state);
  check("oversized message detected", f.some((x) => x.rule === "length"), JSON.stringify(f));
}

console.log("new member");
{
  const state = new DetectionState();
  let last = [];
  for (let i = 0; i < P.floodMaxMessages + 1; i += 1) {
    last = evaluate(sig(`n${i}`, T0, { joinedAt: T0 - 1000 }), P, state);
  }
  check("burst inside grace window raises new_member", last.some((f) => f.rule === "new_member"), JSON.stringify(last));
}
{
  const state = new DetectionState();
  let last = [];
  for (let i = 0; i < P.floodMaxMessages + 1; i += 1) {
    last = evaluate(sig(`o${i}`, T0, { joinedAt: T0 - 10_000_000 }), P, state);
  }
  check("established member raises no new_member", !last.some((f) => f.rule === "new_member"));
}

console.log("state bounds");
{
  const state = new DetectionState();
  for (let i = 0; i < 6000; i += 1) evaluate(sig("x", T0, { userId: i }), P, state);
  check("window store stays bounded", state.size() <= 4000, String(state.size()));
}
{
  const state = new DetectionState();
  for (let i = 0; i < 3; i += 1) evaluate(sig("dup"), P, state);
  state.reset(keyFor(-100, 7));
  const f = evaluate(sig("dup"), P, state);
  check("reset clears the member window", !f.some((x) => x.rule === "duplicate"));
}

console.log("severity");
{
  check("empty list has no strongest", strongest([]) === null);
  const best = strongest([{ rule: "flood", score: 1, detail: "" }, { rule: "duplicate", score: 5, detail: "" }]);
  check("highest score wins", best?.rule === "duplicate", best?.rule);
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
