// Permission Doctor: turns real Telegram chat-member rights into a plain-language
// diagnosis. Pure on purpose, so every rule is testable without a network call.
//
// Nothing here decides authorization. It explains what the bot can and cannot do in a
// community the caller has already been authorized to inspect.

export type Capability =
  | "send_messages"
  | "delete_messages"
  | "restrict_members"
  | "invite_users"
  | "pin_messages"
  | "manage_topics"
  | "post_messages"
  | "edit_posts";

export interface ChatRights {
  status?: string;
  can_send_messages?: boolean;
  can_delete_messages?: boolean;
  can_restrict_members?: boolean;
  can_invite_users?: boolean;
  can_pin_messages?: boolean;
  can_manage_topics?: boolean;
  can_post_messages?: boolean;
  can_edit_messages?: boolean;
}

export interface DoctorInput {
  chatType: string;
  bot: ChatRights | null;
  user: ChatRights | null;
}

export interface DoctorReport {
  botPresent: boolean;
  botAdmin: boolean;
  userAdmin: boolean;
  granted: Capability[];
  missing: Capability[];
  affected: Array<{ capability: Capability; features: string[] }>;
  fixes: string[];
  ok: boolean;
}

/** Which implemented feature stops working when a capability is absent. */
export const CAPABILITY_FEATURES: Record<Capability, string[]> = {
  send_messages: ["welcome", "goodbye", "announcements", "reports"],
  delete_messages: ["anti-spam", "filters", "moderation"],
  restrict_members: ["anti-spam", "moderation", "captcha"],
  invite_users: ["join requests", "invite links", "auto approval"],
  pin_messages: ["announcements", "rules"],
  manage_topics: ["forum topics"],
  post_messages: ["content studio", "scheduled posts"],
  edit_posts: ["content studio", "post editing"],
};

/** The capabilities each chat type needs, in the order the doctor reports them. */
export function requiredCapabilities(chatType: string): Capability[] {
  if (chatType === "channel") {
    return ["post_messages", "edit_posts", "delete_messages", "invite_users"];
  }
  return ["send_messages", "delete_messages", "restrict_members", "invite_users", "pin_messages", "manage_topics"];
}

const RIGHT_FOR: Record<Capability, keyof ChatRights> = {
  send_messages: "can_send_messages",
  delete_messages: "can_delete_messages",
  restrict_members: "can_restrict_members",
  invite_users: "can_invite_users",
  pin_messages: "can_pin_messages",
  manage_topics: "can_manage_topics",
  post_messages: "can_post_messages",
  edit_posts: "can_edit_messages",
};

/** Telegram reports a creator as an administrator for every practical purpose. */
export function isAdminRights(rights: ChatRights | null): boolean {
  const status = String(rights?.status ?? "");
  return status === "administrator" || status === "creator";
}

function isPresent(rights: ChatRights | null): boolean {
  const status = String(rights?.status ?? "");
  return status !== "" && status !== "left" && status !== "kicked";
}

/** A creator implicitly holds every right; Telegram may omit the flags. */
function holds(rights: ChatRights | null, capability: Capability): boolean {
  if (!rights) return false;
  if (rights.status === "creator") return true;
  if (RIGHT_FOR[capability] === "can_send_messages") {
    // Telegram omits can_send_messages for administrators and creators because they can
    // always post, so the status decides first and the flag only breaks a restriction.
    if (rights.status === "administrator" || rights.status === "creator" || rights.status === "member") {
      return true;
    }
    if (rights.status === "restricted") return rights.can_send_messages === true;
    return false;
  }
  return rights[RIGHT_FOR[capability]] === true;
}

const FIX_TEXT: Record<Capability, string> = {
  send_messages: "Let the bot send messages (unmute it or remove its restriction).",
  delete_messages: "Promote the bot with Delete messages.",
  restrict_members: "Promote the bot with Restrict members.",
  invite_users: "Promote the bot with Invite users via link.",
  pin_messages: "Promote the bot with Pin messages.",
  manage_topics: "Promote the bot with Manage topics.",
  post_messages: "Promote the bot to post in this channel.",
  edit_posts: "Promote the bot with Edit messages of others.",
};

export function evaluateDoctor(input: DoctorInput): DoctorReport {
  const required = requiredCapabilities(input.chatType);
  const granted: Capability[] = [];
  const missing: Capability[] = [];
  for (const capability of required) {
    if (holds(input.bot, capability)) granted.push(capability);
    else missing.push(capability);
  }

  const affected = missing.map((capability) => ({
    capability,
    features: CAPABILITY_FEATURES[capability] ?? [],
  }));

  const fixes: string[] = [];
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
    ok: missing.length === 0 && isAdminRights(input.bot),
  };
}

/** Short line for a list screen. Never claims a permission the bot does not hold. */
export function doctorHeadline(report: DoctorReport): string {
  if (!report.botPresent) return "bot not in community";
  if (!report.botAdmin) return "bot is not administrator";
  if (report.missing.length === 0) return "all permissions granted";
  return `${report.missing.length} permission(s) missing`;
}
