// Phase 7 tests: channel references, capability detection, post typing, repositories.
import { parseChannelRef, isChannelType } from "./.channelref.mjs";
import { analyseAllowedUpdates, postTypeOf, hasCaption, textLengthOf } from "./.capability.mjs";
import { ChannelRepository } from "./.channels.mjs";
import { ChannelPostRepository } from "./.channel-posts.mjs";

let pass = 0, fail = 0;
const check = (n, c, d = "") => { if (c) { pass++; console.log(`  PASS ${n}`); } else { fail++; console.log(`  FAIL ${n} ${d}`); } };

console.log("channel references");
{
  const ok = parseChannelRef("-1001234567890");
  check("numeric channel id accepted", ok.ok && ok.kind === "id" && ok.chatId === -1001234567890);
  const at = parseChannelRef("@mychannel");
  check("username accepted", at.ok && at.kind === "username" && at.username === "@mychannel");
  const link = parseChannelRef("t.me/mychannel");
  check("bare t.me link accepted", link.ok && link.username === "@mychannel");
  const https = parseChannelRef("https://t.me/mychannel");
  check("https link accepted", https.ok && https.username === "@mychannel");
  check("empty rejected", parseChannelRef("").ok === false);
  check("group-style id rejected", parseChannelRef("-123456789").ok === false);
  check("positive number rejected", parseChannelRef("1001234567890").ok === false);
  check("garbage rejected", parseChannelRef("not a channel").ok === false);
  check("short username rejected", parseChannelRef("@ab").ok === false);
  check("username starting with a digit rejected", parseChannelRef("@1channel").ok === false);
  check("overflowing id rejected", parseChannelRef("-100999999999999999999").ok === false);
  check("channel type recognised", isChannelType("channel"));
  check("supergroup is not a channel", isChannelType("supergroup") === false);
}

console.log("capability detection");
{
  const cap = analyseAllowedUpdates(["message", "callback_query", "chat_member"]);
  check("known and missing channel_post", cap.known === true && cap.channelPosts === false);
  check("edited not delivered either", cap.editedChannelPosts === false);
}
{
  const cap = analyseAllowedUpdates(["message", "channel_post", "edited_channel_post"]);
  check("channel_post detected", cap.channelPosts === true && cap.editedChannelPosts === true);
}
{
  const cap = analyseAllowedUpdates(null);
  check("absent list is unknown, not false", cap.known === false);
  check("unknown never claims delivery", cap.channelPosts === false);
}

console.log("post typing");
check("text post", postTypeOf({ text: "hello" }) === "text");
check("photo post", postTypeOf({ photo: [{}] }) === "photo");
check("video post", postTypeOf({ video: {} }) === "video");
check("document post", postTypeOf({ document: {} }) === "document");
check("audio post", postTypeOf({ audio: {} }) === "audio");
check("voice post", postTypeOf({ voice: {} }) === "voice");
check("unknown type falls back", postTypeOf({}) === "other");
check("empty photo array is not a photo", postTypeOf({ photo: [] }) === "other");
check("caption detected", hasCaption({ caption: "hi" }) === true);
check("empty caption is absent", hasCaption({ caption: "" }) === false);
check("text length counts the body", textLengthOf({ text: "abcd" }) === 4);
check("caption length counts the caption", textLengthOf({ caption: "abc" }) === 3);
check("no body is zero", textLengthOf({}) === 0);

function store() {
  const rows = [];
  return {
    rows,
    filter: async (q, o = {}) => ({
      items: rows.filter((r) =>
        (q.chat_id === undefined || r.chat_id === q.chat_id) &&
        (q.message_id === undefined || r.message_id === q.message_id) &&
        (q.kind === undefined || r.kind === q.kind) &&
        (q.status === undefined || r.status === q.status)),
    }),
    create: async (d) => { const row = { id: `c${rows.length + 1}`, ...d }; rows.push(row); return row; },
    update: async (id, d) => { const row = rows.find((r) => r.id === id); if (row) Object.assign(row, d); return row; },
  };
}

console.log("channel repository");
{
  const client = store();
  const repo = new ChannelRepository(client);
  const saved = await repo.register({
    chatId: -100111, title: "Alpha", chatType: "channel", description: "d",
    by: 999, permissionsOk: true, permissionsDetail: "post yes", memberCount: 10,
  });
  check("registration creates a row", client.rows.length === 1 && saved?.status === "active");
  check("defaults are off for monitoring", saved?.postMonitoring === false);
  check("notifications default on", saved?.notificationsEnabled === true);

  await repo.register({
    chatId: -100111, title: "Alpha renamed", chatType: "channel", description: "d2",
    by: 999, permissionsOk: true, permissionsDetail: "post yes", memberCount: 11,
  });
  check("duplicate registration does not create a second row", client.rows.length === 1, String(client.rows.length));
  check("re-registration updates the title", (await repo.get(-100111))?.title === "Alpha renamed");

  await repo.register({
    chatId: -100222, title: "Beta", chatType: "channel", description: "",
    by: 999, permissionsOk: true, permissionsDetail: "", memberCount: 5,
  });
  check("a second channel is separate", (await repo.get(-100222))?.title === "Beta");
  check("channels do not leak across ids", (await repo.get(-100111))?.title === "Alpha renamed");

  await repo.patchConfig(-100111, { post_monitoring: true }, 999);
  check("patch applies to the right channel", (await repo.get(-100111))?.postMonitoring === true);
  check("patch does not touch the other channel", (await repo.get(-100222))?.postMonitoring === false);

  check("unregister succeeds", await repo.unregister(-100111) === true);
  check("unregistered channel reports so", (await repo.get(-100111))?.status === "unregistered");
  check("unregistering twice is false", await repo.unregister(-100999) === false);
  check("list hides unregistered channels", (await repo.list()).every((c) => c.status !== "unregistered"));
  check("list keeps one row per chat", (await repo.list()).length === 1);
}
{
  const broken = { filter: async () => { throw new Error("down"); }, create: async () => { throw new Error("down"); }, update: async () => { throw new Error("down"); } };
  const repo = new ChannelRepository(broken);
  check("failed read returns null, not a fake channel", await repo.get(-100111) === null);
  check("failed registration returns null", await repo.register({ chatId: -100111, title: "x", chatType: "channel", description: "", by: 1, permissionsOk: true, permissionsDetail: "", memberCount: 0 }) === null);
}

console.log("channel post events");
{
  const client = store();
  const repo = new ChannelPostRepository(client);
  check("a new post is not already recorded", await repo.alreadyRecorded(-100111, 5, "post") === false);
  check("recording succeeds", await repo.record({ chatId: -100111, messageId: 5, kind: "post", postType: "text", hasCaption: false, textLength: 4 }) === true);
  check("the same post is now blocked", await repo.alreadyRecorded(-100111, 5, "post") === true);
  check("an edit of the same message is a separate event", await repo.alreadyRecorded(-100111, 5, "edited") === false);
  await repo.record({ chatId: -100111, messageId: 5, kind: "edited", postType: "text", hasCaption: false, textLength: 9 });
  check("both events stored", client.rows.length === 2);
  check("another channel is unaffected", await repo.alreadyRecorded(-100222, 5, "post") === false);
  check("count reports exactly", (await repo.count(-100111)).exact === true && (await repo.count(-100111)).value === 2);
}
{
  const broken = { filter: async () => { throw new Error("down"); }, create: async () => { throw new Error("down"); } };
  const repo = new ChannelPostRepository(broken);
  check("unreadable store fails closed on duplicates", await repo.alreadyRecorded(-100111, 1, "post") === true);
  check("unreadable store never records", await repo.record({ chatId: -100111, messageId: 1, kind: "post", postType: "text", hasCaption: false, textLength: 1 }) === false);
  check("unreadable count is unverified", (await repo.count(-100111)).exact === false);
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
