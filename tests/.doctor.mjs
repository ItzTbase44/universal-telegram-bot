// src/lib/community-doctor.ts
var CAPABILITY_FEATURES = {
  send_messages: ["welcome", "goodbye", "announcements", "reports"],
  delete_messages: ["anti-spam", "filters", "moderation"],
  restrict_members: ["anti-spam", "moderation", "captcha"],
  invite_users: ["join requests", "invite links", "auto approval"],
  pin_messages: ["announcements", "rules"],
  manage_topics: ["forum topics"],
  post_messages: ["content studio", "scheduled posts"],
  edit_posts: ["content studio", "post editing"]
};
function requiredCapabilities(chatType) {
  if (chatType === "channel") {
    return ["post_messages", "edit_posts", "delete_messages", "invite_users"];
  }
  return ["send_messages", "delete_messages", "restrict_members", "invite_users", "pin_messages", "manage_topics"];
}
var RIGHT_FOR = {
  send_messages: "can_send_messages",
  delete_messages: "can_delete_messages",
  restrict_members: "can_restrict_members",
  invite_users: "can_invite_users",
  pin_messages: "can_pin_messages",
  manage_topics: "can_manage_topics",
  post_messages: "can_post_messages",
  edit_posts: "can_edit_messages"
};
function isAdminRights(rights) {
  const status = String(rights?.status ?? "");
  return status === "administrator" || status === "creator";
}
function isPresent(rights) {
  const status = String(rights?.status ?? "");
  return status !== "" && status !== "left" && status !== "kicked";
}
function holds(rights, capability) {
  if (!rights) return false;
  if (rights.status === "creator") return true;
  if (RIGHT_FOR[capability] === "can_send_messages") {
    if (rights.status === "administrator" || rights.status === "creator" || rights.status === "member") {
      return true;
    }
    if (rights.status === "restricted") return rights.can_send_messages === true;
    return false;
  }
  return rights[RIGHT_FOR[capability]] === true;
}
var FIX_TEXT = {
  send_messages: "Let the bot send messages (unmute it or remove its restriction).",
  delete_messages: "Promote the bot with Delete messages.",
  restrict_members: "Promote the bot with Restrict members.",
  invite_users: "Promote the bot with Invite users via link.",
  pin_messages: "Promote the bot with Pin messages.",
  manage_topics: "Promote the bot with Manage topics.",
  post_messages: "Promote the bot to post in this channel.",
  edit_posts: "Promote the bot with Edit messages of others."
};
function evaluateDoctor(input) {
  const required = requiredCapabilities(input.chatType);
  const granted = [];
  const missing = [];
  for (const capability of required) {
    if (holds(input.bot, capability)) granted.push(capability);
    else missing.push(capability);
  }
  const affected = missing.map((capability) => ({
    capability,
    features: CAPABILITY_FEATURES[capability] ?? []
  }));
  const fixes = [];
  if (!isPresent(input.bot)) {
    fixes.push("Add the bot to this community first: it is not a member.");
  } else if (!isAdminRights(input.bot)) {
    fixes.push("Promote the bot to administrator with the rights below.");
  }
  for (const capability of missing) fixes.push(FIX_TEXT[capability]);
  if (!isAdminRights(input.user)) {
    fixes.push("Only a Telegram administrator of this community can change these settings.");
  }
  return {
    botPresent: isPresent(input.bot),
    botAdmin: isAdminRights(input.bot),
    userAdmin: isAdminRights(input.user),
    granted,
    missing,
    affected,
    fixes,
    ok: missing.length === 0 && isAdminRights(input.bot)
  };
}
function doctorHeadline(report) {
  if (!report.botPresent) return "bot not in community";
  if (!report.botAdmin) return "bot is not administrator";
  if (report.missing.length === 0) return "all permissions granted";
  return `${report.missing.length} permission(s) missing`;
}
export {
  CAPABILITY_FEATURES,
  doctorHeadline,
  evaluateDoctor,
  isAdminRights,
  requiredCapabilities
};
