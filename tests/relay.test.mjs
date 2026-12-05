// RELAY route model: delivery mode and caption wrappers must survive a round trip.
import { toRoute, makeRouteId } from "./.forward-routes.mjs";

let pass = 0, fail = 0;
const check = (n, c, d = "") => { if (c) { pass++; console.log(`  PASS ${n}`); } else { fail++; console.log(`  FAIL ${n} ${d}`); } };

const base = {
  id: "x", route_id: "r1", name: "relay", source_chat_id: -100, source_chat_type: "supergroup",
  dest_chat_id: -200, dest_chat_type: "channel", enabled: true,
  caption_mode: "custom", caption_template: "tpl", keywords_include: "a,b", keywords_exclude: "c",
  media_types: "photo,video", created_by: 1, config_version: 3,
};

const plain = toRoute(base);
check("defaults to copy mode", plain.deliveryMode === "copy", plain.deliveryMode);
check("empty wrappers by default", plain.captionPrefix === "" && plain.captionSuffix === "");

const forward = toRoute({ ...base, delivery_mode: "forward", caption_prefix: "PRE ", caption_suffix: " POST" });
check("forward mode is read", forward.deliveryMode === "forward");
check("prefix is read", forward.captionPrefix === "PRE ");
check("suffix is read", forward.captionSuffix === " POST");

const junk = toRoute({ ...base, delivery_mode: "teleport", caption_prefix: null });
check("unknown mode falls back to copy", junk.deliveryMode === "copy");
check("null wrapper becomes empty string", junk.captionPrefix === "");

check("enabled false is honoured", toRoute({ ...base, enabled: false }).enabled === false);
check("route ids are distinct", makeRouteId(1) !== makeRouteId(2));

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
