// NEXUS SUPPORT persistence: one row per ticket, the conversation kept as a bounded JSON thread.
//
// Confidentiality rule: a ticket is readable by its author and by holders of support.manage only.
// Nothing here sends notifications; the command layer does that after a confirmed write.

export type TicketStatus = "OPEN" | "IN_PROGRESS" | "WAITING_FOR_USER" | "RESOLVED" | "CLOSED";
export type TicketPriority = "LOW" | "NORMAL" | "HIGH";

export interface TicketMessage {
  at: string;
  actorId: number;
  body: string;
  internal: boolean;
}

export interface Ticket {
  id: string;
  userId: number;
  subject: string;
  status: TicketStatus;
  priority: TicketPriority;
  assignedTo: number | null;
  thread: TicketMessage[];
  closedAt: string;
  createdAt: string;
}

export interface TicketClient {
  filter(query: Record<string, unknown>, options?: { limit?: number; sort?: string }): Promise<{ items?: Array<Record<string, unknown>> }>;
  create(data: Record<string, unknown>): Promise<Record<string, unknown>>;
  update(id: string, data: Record<string, unknown>): Promise<Record<string, unknown>>;
}

const STATUSES: TicketStatus[] = ["OPEN", "IN_PROGRESS", "WAITING_FOR_USER", "RESOLVED", "CLOSED"];
const PRIORITIES: TicketPriority[] = ["LOW", "NORMAL", "HIGH"];

export function parseTicketStatus(value: unknown): TicketStatus {
  const raw = String(value ?? "").toUpperCase();
  return (STATUSES as string[]).includes(raw) ? (raw as TicketStatus) : "OPEN";
}

export function parsePriority(value: unknown): TicketPriority {
  const raw = String(value ?? "").toUpperCase();
  return (PRIORITIES as string[]).includes(raw) ? (raw as TicketPriority) : "NORMAL";
}

export function isOpenStatus(status: TicketStatus): boolean {
  return status !== "RESOLVED" && status !== "CLOSED";
}

export function parseThread(raw: unknown): TicketMessage[] {
  if (typeof raw !== "string" || raw.trim() === "") return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((entry) => entry && typeof entry === "object")
      .map((entry) => ({
        at: String((entry as Record<string, unknown>).at ?? ""),
        actorId: Number((entry as Record<string, unknown>).actorId ?? 0),
        body: String((entry as Record<string, unknown>).body ?? "").slice(0, 1500),
        internal: Boolean((entry as Record<string, unknown>).internal),
      }));
  } catch {
    return [];
  }
}

/** Thread is bounded: the newest 40 entries survive, so a row never grows without limit. */
export function appendMessage(thread: TicketMessage[], message: TicketMessage, cap = 40): TicketMessage[] {
  const next = [...thread, { ...message, body: message.body.slice(0, 1500) }];
  return next.length > cap ? next.slice(next.length - cap) : next;
}

export type TicketAction = "start" | "wait" | "resolve" | "reopen" | "close";

/** Pure status transition. Illegal moves return null rather than guessing. */
export function nextStatus(current: TicketStatus, action: TicketAction): TicketStatus | null {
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

export function mapTicket(record: Record<string, unknown>): Ticket {
  return {
    id: String(record.id ?? ""),
    userId: Number(record.user_id ?? 0),
    subject: String(record.subject ?? "").slice(0, 120),
    status: parseTicketStatus(record.status),
    priority: parsePriority(record.priority),
    assignedTo: typeof record.assigned_to === "number" ? record.assigned_to : null,
    thread: parseThread(record.thread),
    closedAt: String(record.closed_at ?? ""),
    createdAt: String(record.created_date ?? ""),
  };
}

export class SupportRepository {
  constructor(private readonly client: TicketClient) {}

  async create(input: { userId: number; subject: string; body: string; priority?: TicketPriority }): Promise<Ticket | null> {
    const thread = appendMessage([], {
      at: new Date().toISOString(),
      actorId: input.userId,
      body: input.body,
      internal: false,
    });
    try {
      const row = await this.client.create({
        user_id: input.userId,
        subject: input.subject.slice(0, 120),
        status: "OPEN",
        priority: input.priority ?? "NORMAL",
        thread: JSON.stringify(thread),
      });
      return mapTicket(row);
    } catch {
      return null;
    }
  }

  async get(id: string): Promise<Ticket | null> {
    try {
      const page = await this.client.filter({ id }, { limit: 1 });
      const row = (page.items ?? [])[0];
      return row ? mapTicket(row) : null;
    } catch {
      return null;
    }
  }

  async byUser(userId: number, limit = 5): Promise<Ticket[]> {
    try {
      const page = await this.client.filter({ user_id: userId }, { limit, sort: "-created_date" });
      return (page.items ?? []).map(mapTicket);
    } catch {
      return [];
    }
  }

  /** Open queue for the support panel. Unreadable store yields an empty queue, never a fake one. */
  async queue(limit = 8): Promise<Ticket[]> {
    try {
      const page = await this.client.filter({}, { limit: 40, sort: "-created_date" });
      return (page.items ?? []).map(mapTicket).filter((ticket) => isOpenStatus(ticket.status)).slice(0, limit);
    } catch {
      return [];
    }
  }

  async append(id: string, message: TicketMessage): Promise<boolean> {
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

  async setStatus(id: string, status: TicketStatus): Promise<boolean> {
    try {
      await this.client.update(id, {
        status,
        ...(status === "CLOSED" ? { closed_at: new Date().toISOString() } : {}),
      });
      return true;
    } catch {
      return false;
    }
  }

  async assign(id: string, actorId: number): Promise<boolean> {
    try {
      await this.client.update(id, { assigned_to: actorId, status: "IN_PROGRESS" });
      return true;
    } catch {
      return false;
    }
  }

  /** Read-back verification for status writes. */
  async verifyStatus(id: string, status: TicketStatus): Promise<boolean> {
    const ticket = await this.get(id);
    return ticket?.status === status;
  }
}
