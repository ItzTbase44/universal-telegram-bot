// src/lib/support.ts
var STATUSES = ["OPEN", "IN_PROGRESS", "WAITING_FOR_USER", "RESOLVED", "CLOSED"];
var PRIORITIES = ["LOW", "NORMAL", "HIGH"];
function parseTicketStatus(value) {
  const raw = String(value ?? "").toUpperCase();
  return STATUSES.includes(raw) ? raw : "OPEN";
}
function parsePriority(value) {
  const raw = String(value ?? "").toUpperCase();
  return PRIORITIES.includes(raw) ? raw : "NORMAL";
}
function isOpenStatus(status) {
  return status !== "RESOLVED" && status !== "CLOSED";
}
function parseThread(raw) {
  if (typeof raw !== "string" || raw.trim() === "") return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((entry) => entry && typeof entry === "object").map((entry) => ({
      at: String(entry.at ?? ""),
      actorId: Number(entry.actorId ?? 0),
      body: String(entry.body ?? "").slice(0, 1500),
      internal: Boolean(entry.internal)
    }));
  } catch {
    return [];
  }
}
function appendMessage(thread, message, cap = 40) {
  const next = [...thread, { ...message, body: message.body.slice(0, 1500) }];
  return next.length > cap ? next.slice(next.length - cap) : next;
}
function nextStatus(current, action) {
  switch (action) {
    case "start":
      return current === "CLOSED" ? null : "IN_PROGRESS";
    case "wait":
      return current === "CLOSED" || current === "RESOLVED" ? null : "WAITING_FOR_USER";
    case "resolve":
      return current === "CLOSED" ? null : "RESOLVED";
    case "reopen":
      return current === "RESOLVED" || current === "CLOSED" ? "OPEN" : null;
    case "close":
      return current === "CLOSED" ? null : "CLOSED";
    default:
      return null;
  }
}
function mapTicket(record) {
  return {
    id: String(record.id ?? ""),
    userId: Number(record.user_id ?? 0),
    subject: String(record.subject ?? "").slice(0, 120),
    status: parseTicketStatus(record.status),
    priority: parsePriority(record.priority),
    assignedTo: typeof record.assigned_to === "number" ? record.assigned_to : null,
    thread: parseThread(record.thread),
    closedAt: String(record.closed_at ?? ""),
    createdAt: String(record.created_date ?? "")
  };
}
var SupportRepository = class {
  constructor(client) {
    this.client = client;
  }
  async create(input) {
    const thread = appendMessage([], {
      at: (/* @__PURE__ */ new Date()).toISOString(),
      actorId: input.userId,
      body: input.body,
      internal: false
    });
    try {
      const row = await this.client.create({
        user_id: input.userId,
        subject: input.subject.slice(0, 120),
        status: "OPEN",
        priority: input.priority ?? "NORMAL",
        thread: JSON.stringify(thread)
      });
      return mapTicket(row);
    } catch {
      return null;
    }
  }
  async get(id) {
    try {
      const page = await this.client.filter({ id }, { limit: 1 });
      const row = (page.items ?? [])[0];
      return row ? mapTicket(row) : null;
    } catch {
      return null;
    }
  }
  async byUser(userId, limit = 5) {
    try {
      const page = await this.client.filter({ user_id: userId }, { limit, sort: "-created_date" });
      return (page.items ?? []).map(mapTicket);
    } catch {
      return [];
    }
  }
  /** Open queue for the support panel. Unreadable store yields an empty queue, never a fake one. */
  async queue(limit = 8) {
    try {
      const page = await this.client.filter({}, { limit: 40, sort: "-created_date" });
      return (page.items ?? []).map(mapTicket).filter((ticket) => isOpenStatus(ticket.status)).slice(0, limit);
    } catch {
      return [];
    }
  }
  async append(id, message) {
    const ticket = await this.get(id);
    if (!ticket) return false;
    const thread = appendMessage(ticket.thread, message);
    try {
      await this.client.update(id, { thread: JSON.stringify(thread) });
      return true;
    } catch {
      return false;
    }
  }
  async setStatus(id, status) {
    try {
      await this.client.update(id, {
        status,
        ...status === "CLOSED" ? { closed_at: (/* @__PURE__ */ new Date()).toISOString() } : {}
      });
      return true;
    } catch {
      return false;
    }
  }
  async assign(id, actorId) {
    try {
      await this.client.update(id, { assigned_to: actorId, status: "IN_PROGRESS" });
      return true;
    } catch {
      return false;
    }
  }
  /** Read-back verification for status writes. */
  async verifyStatus(id, status) {
    const ticket = await this.get(id);
    return ticket?.status === status;
  }
};
export {
  SupportRepository,
  appendMessage,
  isOpenStatus,
  mapTicket,
  nextStatus,
  parsePriority,
  parseThread,
  parseTicketStatus
};
