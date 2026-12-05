// Fixture builder: a malformed command must be reported as a fixture defect, not a bot defect.
import {
  commandUpdate, messageUpdate, editedMessageUpdate, channelPostUpdate, editedChannelPostUpdate,
  callbackUpdate, chatMemberUpdate, joinRequestUpdate, validateUpdate, assertValidUpdate, commandEntity,
} from "./.fixtures.mjs";

let pass = 0, fail = 0;
function check(name, ok, extra) {
  if (ok) { pass += 1; console.log("  PASS " + name); }
  else { fail += 1; console.log("  FAIL " + name, extra ?? ""); }
}

console.log("fixtures");
const base = { updateId: 1001, from: { id: 8435391488, is_bot: false, first_name: "Owner" } };

const cmd = commandUpdate("/grantpremium 777000555", base);
const cmdEntity = cmd.message.entities[0];
check("command update is valid", validateUpdate(cmd).ok, validateUpdate(cmd).problems);
check("command entity present", cmdEntity.type === "bot_command");
check("command entity covers the command only", cmdEntity.offset === 0 && cmdEntity.length === "/grantpremium".length);
check("argument preserved", cmd.message.text === "/grantpremium 777000555");

const at = commandUpdate("/owners@ItzGCMbot", base);
check("bot username suffix valid", validateUpdate(at).ok);
check("suffix length covers the whole token", at.message.entities[0].length === "/owners@ItzGCMbot".length);

const bare = commandUpdate("owners", base);
check("missing slash is repaired", bare.message.text === "/owners");

const message = messageUpdate("hello", base);
check("plain message valid", validateUpdate(message).ok);
check("plain message has no command entity", message.message.entities === undefined);

check("edited message valid", validateUpdate(editedMessageUpdate("hi", base)).ok);
check("channel post valid", validateUpdate(channelPostUpdate("post", base)).ok);
check("edited channel post valid", validateUpdate(editedChannelPostUpdate("post", base)).ok);
check("callback valid", validateUpdate(callbackUpdate("rl:p", base)).ok);
check("chat member valid", validateUpdate(chatMemberUpdate({ ...base, userId: 555, newStatus: "member" })).ok);
check("join request valid", validateUpdate(joinRequestUpdate({ ...base, userId: 556, inviteLinkName: "vip" })).ok);
check("join request carries link name", joinRequestUpdate({ ...base, userId: 556, inviteLinkName: "vip" }).chat_join_request.invite_link.name === "vip");

// The exact defect that cost a full investigation: a command with no entity.
const malformed = commandUpdate("/ping", base);
delete malformed.message.entities;
const verdict = validateUpdate(malformed);
check("missing command entity is flagged", !verdict.ok);
check("flagged as fixture-invalid, not a bot defect", verdict.problems.every((problem) => problem.kind === "fixture-invalid"));
check("problem names the field", verdict.problems.some((problem) => problem.field === "message.entities"));

const wrongLength = commandUpdate("/ping", base);
wrongLength.message.entities = [{ type: "bot_command", offset: 0, length: 2 }];
check("wrong entity length is flagged", !validateUpdate(wrongLength).ok);

const noId = commandUpdate("/ping", base);
delete noId.update_id;
check("missing update_id is flagged", !validateUpdate(noId).ok);

let threw = false;
try { assertValidUpdate(malformed); } catch { threw = true; }
check("assertValidUpdate throws on a malformed fixture", threw);
check("assertValidUpdate passes a good fixture", (() => { try { assertValidUpdate(cmd); return true; } catch { return false; } })());

check("commandEntity ignores arguments", commandEntity("/relay kw r1 include X").length === "/relay".length);
check("distinct update ids", commandUpdate("/a", base).update_id !== commandUpdate("/b", { ...base, updateId: 1002 }).update_id);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
