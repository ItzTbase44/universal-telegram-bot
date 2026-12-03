// Event normalization and membership transition classification.
import { normalizeUpdate, classifyMembership, transitionKey } from "./.events.mjs";

let pass = 0, fail = 0;
const check = (n, c, d = "") => { if (c) { pass++; } else { fail++; console.log(`  FAIL ${n} ${d}`); } };
const NOW = Date.UTC(2026, 11, 3, 12, 0, 0);
const chat = { id: -1005771704485, type: "supergroup", title: "adda group" };
const from = { id: 8435391488, is_bot: false, first_name: "O" };

console.log("normalization");
{
  const m = normalizeUpdate({ update_id: 1, message: { message_id: 5, chat, from, text: "secret content" } }, NOW);
  check("message normalizes", m.type === "message" && m.chatId === chat.id && m.actorId === from.id, m.type);
  check("message reference is kept", m.messageId === 5);
  check("update id is kept", m.updateId === 1);
  check("correlation id derives from the update", m.correlationId === "u1");
  check("no message text is stored", JSON.stringify(m).includes("secret content") === false);
  check("status is normalized", m.status === "normalized");

  check("edited message is distinct", normalizeUpdate({ update_id: 2, edited_message: { message_id: 6, chat, from, text: "x" } }, NOW).type === "message.edited");
  const post = normalizeUpdate({ update_id: 3, channel_post: { message_id: 7, chat: { id: -1003911836508, type: "channel" } } }, NOW);
  check("channel post is distinct", post.type === "channel_post" && post.chatType === "channel");
  check("edited channel post is distinct", normalizeUpdate({ update_id: 4, edited_channel_post: { message_id: 8, chat } }, NOW).type === "channel_post.edited");
  check("callback normalizes with its chat", normalizeUpdate({ update_id: 5, callback_query: { id: "c", from, data: "g:o", message: { message_id: 9, chat } } }, NOW).type === "callback");
  check("chat_member normalizes", normalizeUpdate({ update_id: 6, chat_member: { chat, from: { id: 7 }, old_chat_member: { status: "left" }, new_chat_member: { status: "member", user: { id: 7 } } } }, NOW).type === "member.status");
  check("my_chat_member normalizes", normalizeUpdate({ update_id: 7, my_chat_member: { chat, from: { id: 8844372626 }, old_chat_member: { status: "left" }, new_chat_member: { status: "member", user: { id: 8844372626 } } } }, NOW).type === "bot.membership");
  const jr = normalizeUpdate({ update_id: 8, chat_join_request: { chat, from: { id: 99 }, date: 1 } }, NOW);
  check("join request normalizes", jr.type === "join_request" && jr.actorId === 99);
  const unknown = normalizeUpdate({ update_id: 9, poll: {} }, NOW);
  check("an unsupported update is reported, not dropped", unknown.status === "ignored" && unknown.reason.length > 0);
  check("an unsupported update has no chat", unknown.chatId === null);
}

console.log("membership transitions");
{
  const joined = classifyMembership("left", "member", false);
  check("left -> member is a join", joined.kind === "joined" && joined.isJoin === true);
  check("a kicked member rejoining is a join", classifyMembership("kicked", "member", false).isJoin === true);
  check("lifting a restriction is not a join", classifyMembership("restricted", "member", false).isJoin === false);
  check("member -> administrator is not a join", classifyMembership("member", "administrator", false).isJoin === false);
  check("member -> administrator is a promotion", classifyMembership("member", "administrator", false).kind === "promoted");
  check("member -> restricted is not a join", classifyMembership("member", "restricted", false).isJoin === false);
  check("member -> restricted is a status change", classifyMembership("member", "restricted", false).kind === "status");
  check("member -> member is not a join", classifyMembership("member", "member", false).isJoin === false);
  check("member -> left is a departure", classifyMembership("member", "left", false).kind === "left");
  check("member -> kicked is a removal", classifyMembership("member", "kicked", false).kind === "removed");
  check("a bot is never counted as a joining member", classifyMembership("left", "member", true).isJoin === false);
  check("a bot change is labelled", classifyMembership("left", "administrator", true).kind === "bot");
  check("creator promotion is not a join", classifyMembership("member", "creator", false).isJoin === false);
}

console.log("transition dedupe");
{
  check("the same transition in one second collapses", transitionKey(-100, 7, "joined", 1764763200) === transitionKey(-100, 7, "joined", 1764763200.7));
  check("a different member does not collapse", transitionKey(-100, 7, "joined", 1764763200) !== transitionKey(-100, 8, "joined", 1764763200));
  check("a different community does not collapse", transitionKey(-100, 7, "joined", 1764763200) !== transitionKey(-200, 7, "joined", 1764763200));
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
