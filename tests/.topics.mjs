// src/lib/topics.ts
function topicSupport(chatType, isForum) {
  if (chatType !== "supergroup") {
    return { supported: false, reason: "Forum topics exist only in supergroups with Topics turned on." };
  }
  if (isForum !== true) {
    return {
      supported: false,
      reason: "This supergroup does not have Topics enabled. Turn on Topics in the group settings, then reopen this screen."
    };
  }
  return { supported: true, reason: "" };
}
function canManageTopics(member) {
  if (!member) return false;
  const status = String(member.status ?? "");
  if (status !== "administrator" && status !== "creator") return false;
  if (status === "creator") return true;
  return member.can_manage_topics === true;
}
function topicRemediation(message) {
  const text = String(message ?? "").toLowerCase();
  if (text.includes("not enough rights") || text.includes("have no rights")) {
    return "The bot needs the Manage topics right in this group. Add it in group settings, then try again.";
  }
  if (text.includes("topic_closed") || text.includes("topic closed") || text.includes("topic was closed")) {
    return "That topic is closed. Reopen it before posting or editing inside it.";
  }
  if (text.includes("topic_id_invalid") || text.includes("topic not found")) {
    return "Telegram did not recognise that topic. It may have been deleted.";
  }
  if (text.includes("not a forum")) {
    return "Topics are not enabled in this group.";
  }
  return "Telegram rejected the request. Re-run the Permission Doctor and try again.";
}
export {
  canManageTopics,
  topicRemediation,
  topicSupport
};
