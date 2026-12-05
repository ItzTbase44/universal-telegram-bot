// Advanced RELAY evaluation: filters, limits and loop detection.
import {
  evaluateRule, matchKeyword, hasLink, isForwarded, loopRisk, deliveryAllowed, finalCaption, deliveryKey,
} from "./.relay-rules.mjs";

let pass = 0, fail = 0;
const check = (n, c, d = "") => { if (c) { pass++; console.log(`  PASS ${n}`); } else { fail++; console.log(`  FAIL ${n} ${d}`); } };

const rule = (over = {}) => ({
  routeId: "r1", sourceChatId: -100, destChatId: -200, enabled: true,
  keywordsInclude: [], keywordsExclude: [], mediaTypes: [],
  blockLinks: false, blockForwarded: false, deliveryLimit: 0,
  captionMode: "keep", captionTemplate: "", captionPrefix: "", captionSuffix: "",
  ...over,
});

console.log("keywords");
check("contains matches inside a sentence", matchKeyword("hello NEXUS_RELAY_TEST_074 world", "nexus_relay_test_074"));
check("exact refuses a substring", !matchKeyword("hello NEXUS_RELAY_TEST_074 world", "nexus_relay_test_074", "exact"));
check("exact matches the whole body", matchKeyword(" NEXUS_RELAY_TEST_074 ", "NEXUS_RELAY_TEST_074", "exact"));
check("empty keyword never matches", !matchKeyword("anything", "   "));

console.log("content filters");
check("url entity counts as a link", hasLink({ message_id: 1, text: "hi", entities: [{ type: "url" }] }));
check("bare domain counts as a link", hasLink({ message_id: 1, text: "visit www.example.com" }));
check("plain text is not a link", !hasLink({ message_id: 1, text: "no links here" }));
check("forward_origin marks a forward", isForwarded({ message_id: 1, forward_origin: { type: "channel" } }));
check("plain message is not a forward", !isForwarded({ message_id: 1, text: "hi" }));
check("block links refuses a linked message", evaluateRule(rule({ blockLinks: true }), { message_id: 1, text: "see https://x.tld" }).forward === false);
check("block forwarded refuses a forward", evaluateRule(rule({ blockForwarded: true }), { message_id: 1, forward_origin: {} }).forward === false);
check("media filter refuses a photo", evaluateRule(rule({ mediaTypes: ["text"] }), { message_id: 1, photo: [{}] }).forward === false);
check("media filter allows text", evaluateRule(rule({ mediaTypes: ["text"] }), { message_id: 1, text: "hi" }).forward === true);
check("paused rule never forwards", evaluateRule(rule({ enabled: false }), { message_id: 1, text: "hi" }).forward === false);

console.log("delivery limits");
check("no limit always allows", deliveryAllowed(99, 0).allowed);
check("limit blocks at the cap", !deliveryAllowed(5, 5).allowed);
check("below the cap allows", deliveryAllowed(4, 5).allowed);
check("evaluation honours the limit", evaluateRule(rule({ deliveryLimit: 2 }), { message_id: 1, text: "x" }, { delivered: 2 }).forward === false);

console.log("loops");
check("same source and destination is refused", loopRisk(rule({ destChatId: -100 }), []) !== null);
const a = rule({ routeId: "a", sourceChatId: -1, destChatId: -2 });
const b = rule({ routeId: "b", sourceChatId: -2, destChatId: -1 });
check("reverse pair is a loop", loopRisk(a, [b]) !== null);
check("unrelated route is not a loop", loopRisk(a, [rule({ routeId: "c", sourceChatId: -3, destChatId: -4 })]) === null);

console.log("captions");
check("prefix and suffix wrap the caption", finalCaption(rule({ captionPrefix: "[", captionSuffix: "]" }), "hi") === "[hi]");
check("null caption stays null", finalCaption(rule(), null) === null);
check("empty wrap collapses to null", finalCaption(rule({ captionPrefix: " " }), "") === null);
check("caption is bounded to 1024", finalCaption(rule({ captionSuffix: "x".repeat(2000) }), "hi").length === 1024);
check("delivery key is stable", deliveryKey("r1", -100, 7) === deliveryKey("r1", -100, 7));

console.log(`\n${pass} passed, ${fail} failed`);
if (fail > 0) process.exit(1);
