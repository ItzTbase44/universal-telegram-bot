// Forum topics.
//
// The Bot API can create, edit, close, reopen and delete topics, and it can tell you whether
// a supergroup is a forum. It cannot list the topics that already exist, so this build only
// knows about topics it created or saw in an update. That limit is stated to the user rather
// than papered over with a guess.

export interface TopicSupport {
  supported: boolean;
  reason: string;
}

export function topicSupport(chatType: string | undefined, isForum: boolean | undefined): TopicSupport {
  if (chatType !== "supergroup") {
    return { supported: false, reason: "Forum topics exist only in supergroups with Topics turned on." };
  }
  if (isForum !== true) {
    return {
      supported: false,
      reason:
        "This supergroup does not have Topics enabled. Turn on Topics in the group settings, then reopen this screen.",
    };
  }
  return { supported: true, reason: "" };
}

export interface TopicMember {
  status?: string;
  can_manage_topics?: boolean;
}

/** A topic write needs administrator rights plus can_manage_topics, read fresh every time. */
export function canManageTopics(member: TopicMember | null | undefined): boolean {
  if (!member) return false;
  const status = String(member.status ?? "");
  if (status !== "administrator" && status !== "creator") return false;
  if (status === "creator") return true;
  return member.can_manage_topics === true;
}

/** Turns a Telegram failure into a fix the person can actually perform. */
export function topicRemediation(message: string): string {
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

export interface TopicRow {
  chatId: number;
  threadId: number;
  name: string;
  status: "open" | "closed" | "deleted";
  createdBy: number;
  at: string;
}

export interface TopicRepository {
  record: (row: TopicRow) => Promise<boolean>;
  setStatus: (chatId: number, threadId: number, status: TopicRow["status"]) => Promise<boolean>;
  list: (chatId: number, limit?: number) => Promise<TopicRow[]>;
  find: (chatId: number, threadId: number) => Promise<TopicRow | null>;
}
