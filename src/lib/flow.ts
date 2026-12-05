// NEXUS FLOW — event-driven automation.
//
// A workflow is a trigger plus optional conditions plus an ordered list of actions. Nothing here
// performs a side effect: the command layer runs actions through the Action Journal after this
// module has decided, deterministically, whether the workflow should fire at all.
//
// Safety rules encoded here:
//  - a workflow is created DISABLED and never enables itself;
//  - one event fires a given workflow at most once (dedupe key), which also stops self-loops;
//  - a depth budget stops chains of workflows triggering each other;
//  - only allowlisted, non-punitive action kinds exist.

export type FlowTrigger =
  | "message"
  | "member_joined"
  | "join_request"
  | "channel_post"
  | "security_incident"
  | "config_change"
  | "manual";

export type FlowState = "ACTIVE" | "PAUSED" | "DISABLED";

export type FlowActionKind = "notify_owners" | "send_chat_message" | "insight_digest" | "studio_announce" | "support_ticket";

export interface FlowAction {
  kind: FlowActionKind;
  text: string;
}

export interface FlowConditions {
  /** Case-insensitive substring match against the event text, when the trigger carries text. */
  keywords?: string[];
  /** Whole-message equality; stronger than keywords and evaluated first. */
  exact?: string;
  /** "any" | "text" | "media" */
  messageType?: "any" | "text" | "media";
  /** Restrict to one security level (shield state) at match time. */
  securityLevel?: "NORMAL" | "ELEVATED" | "CRITICAL" | "CUSTOM";
  /** Restrict to one membership kind: joined | left | removed. */
  membership?: "joined" | "left" | "removed";
}

export interface FlowWorkflow {
  id: string;
  chatId: number;
  name: string;
  trigger: FlowTrigger;
  conditions: FlowConditions;
  actions: FlowAction[];
  state: FlowState;
  enabled: boolean;
  runCount: number;
  lastRunAt: string;
  error: string;
  createdAt: string;
  createdBy: number;
}

export interface FlowEvent {
  id: string;
  chatId: number | null;
  trigger: FlowTrigger;
  text?: string;
  messageType?: "text" | "media";
  securityLevel?: string;
  membership?: string;
  depth?: number;
  actorId?: number;
}

export const MAX_ACTION_CHAINS = 2;

const TRIGGERS: FlowTrigger[] = [
  "message", "member_joined", "join_request", "channel_post", "security_incident", "config_change", "manual",
];

const ACTION_KINDS: FlowActionKind[] = ["notify_owners", "send_chat_message", "insight_digest", "studio_announce", "support_ticket"];

export function isFlowTrigger(value: unknown): value is FlowTrigger {
  return typeof value === "string" && (TRIGGERS as string[]).includes(value);
}

export function isActionKind(value: unknown): value is FlowActionKind {
  return typeof value === "string" && (ACTION_KINDS as string[]).includes(value);
}

export function parseFlowState(value: unknown): FlowState {
  const raw = String(value ?? "").toUpperCase();
  return raw === "ACTIVE" || raw === "PAUSED" ? (raw as FlowState) : "DISABLED";
}

export function parseConditions(raw: unknown): FlowConditions {
  if (typeof raw !== "string" || raw.trim() === "") return {};
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const conditions: FlowConditions = {};
    if (Array.isArray(parsed.keywords)) {
      conditions.keywords = parsed.keywords.map((k) => String(k)).filter(Boolean).slice(0, 10);
    }
    if (typeof parsed.exact === "string" && parsed.exact !== "") conditions.exact = parsed.exact;
    if (parsed.messageType === "text" || parsed.messageType === "media" || parsed.messageType === "any") {
      conditions.messageType = parsed.messageType;
    }
    if (["NORMAL", "ELEVATED", "CRITICAL", "CUSTOM"].includes(String(parsed.securityLevel))) {
      conditions.securityLevel = parsed.securityLevel as FlowConditions["securityLevel"];
    }
    if (["joined", "left", "removed"].includes(String(parsed.membership))) {
      conditions.membership = parsed.membership as FlowConditions["membership"];
    }
    return conditions;
  } catch {
    return {};
  }
}

export function parseActions(raw: unknown): FlowAction[] {
  if (typeof raw !== "string" || raw.trim() === "") return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((entry) => entry && isActionKind((entry as Record<string, unknown>).kind))
      .map((entry) => ({
        kind: (entry as Record<string, unknown>).kind as FlowActionKind,
        text: String((entry as Record<string, unknown>).text ?? "").slice(0, 500),
      }))
      .slice(0, 3);
  } catch {
    return [];
  }
}

export function mapWorkflow(record: Record<string, unknown>): FlowWorkflow {
  return {
    id: String(record.id ?? ""),
    chatId: Number(record.chat_id ?? 0),
    name: String(record.name ?? "").slice(0, 60),
    trigger: isFlowTrigger(record.trigger) ? record.trigger : "message",
    conditions: parseConditions(record.conditions),
    actions: parseActions(record.actions),
    state: parseFlowState(record.state),
    enabled: record.enabled === true,
    runCount: Number(record.run_count ?? 0),
    lastRunAt: String(record.last_run_at ?? ""),
    error: String(record.error ?? ""),
    createdAt: String(record.created_date ?? ""),
    createdBy: Number(record.created_by ?? 0),
  };
}

/** Conditions are evaluated only against what the event actually carries. Missing data never matches. */
export function matchesConditions(workflow: FlowWorkflow, event: FlowEvent): boolean {
  const conditions = workflow.conditions;
  if (conditions.exact !== undefined) {
    if (event.text === undefined || event.text !== conditions.exact) return false;
  }
  if (conditions.keywords && conditions.keywords.length > 0) {
    if (event.text === undefined) return false;
    const haystack = event.text.toLowerCase();
    if (!conditions.keywords.some((keyword) => haystack.includes(keyword.toLowerCase()))) return false;
  }
  if (conditions.messageType && conditions.messageType !== "any") {
    if (event.messageType !== conditions.messageType) return false;
  }
  if (conditions.securityLevel) {
    if (event.securityLevel !== conditions.securityLevel) return false;
  }
  if (conditions.membership) {
    if (event.membership !== conditions.membership) return false;
  }
  return true;
}

export function dedupeKey(workflowId: string, eventId: string): string {
  return `${workflowId}:${eventId}`;
}

export interface FlowDecision {
  fire: boolean;
  reason: string;
}

/** Pure decision: state, trigger, tenant, loop budget and conditions, in that order. */
export function decide(workflow: FlowWorkflow, event: FlowEvent): FlowDecision {
  if (workflow.state !== "ACTIVE" || !workflow.enabled) return { fire: false, reason: `workflow is ${workflow.state}` };
  if (workflow.trigger !== event.trigger) return { fire: false, reason: "trigger mismatch" };
  if (event.chatId === null || workflow.chatId !== event.chatId) return { fire: false, reason: "different community" };
  if ((event.depth ?? 0) > MAX_ACTION_CHAINS) return { fire: false, reason: "loop budget exhausted" };
  if (workflow.actions.length === 0) return { fire: false, reason: "workflow has no actions" };
  if (!matchesConditions(workflow, event)) return { fire: false, reason: "conditions not met" };
  return { fire: true, reason: "matched" };
}

export interface FlowClient {
  filter(query: Record<string, unknown>, options?: { limit?: number; sort?: string }): Promise<{ items?: Array<Record<string, unknown>> }>;
  create(data: Record<string, unknown>): Promise<Record<string, unknown>>;
  update(id: string, data: Record<string, unknown>): Promise<Record<string, unknown>>;
}

export class FlowRepository {
  constructor(private readonly client: FlowClient, private readonly runs: FlowClient | null = null) {}

  async list(chatId: number, limit = 8): Promise<FlowWorkflow[]> {
    try {
      const page = await this.client.filter({ chat_id: chatId }, { limit: 20, sort: "-created_date" });
      return (page.items ?? []).map(mapWorkflow).slice(0, limit);
    } catch {
      return [];
    }
  }

  /** Every active workflow for a chat, used by the event middleware. */
  async active(chatId: number): Promise<FlowWorkflow[]> {
    const all = await this.list(chatId, 20);
    return all.filter((workflow) => workflow.state === "ACTIVE" && workflow.enabled);
  }

  async get(id: string): Promise<FlowWorkflow | null> {
    try {
      const page = await this.client.filter({ id }, { limit: 1 });
      const row = (page.items ?? [])[0];
      return row ? mapWorkflow(row) : null;
    } catch {
      return null;
    }
  }

  async create(input: { chatId: number; name: string; trigger: FlowTrigger; conditions: FlowConditions; actions: FlowAction[]; actorId: number }): Promise<FlowWorkflow | null> {
    try {
      const row = await this.client.create({
        chat_id: input.chatId,
        name: input.name.slice(0, 60),
        trigger: input.trigger,
        conditions: JSON.stringify(input.conditions),
        actions: JSON.stringify(input.actions),
        state: "DISABLED",
        enabled: false,
        run_count: 0,
        created_by: input.actorId,
        updated_by: input.actorId,
      });
      return mapWorkflow(row);
    } catch {
      return null;
    }
  }

  async setState(id: string, state: FlowState, actorId: number): Promise<boolean> {
    try {
      await this.client.update(id, { state, enabled: state === "ACTIVE", updated_by: actorId });
      return true;
    } catch {
      return false;
    }
  }

  async updateTrigger(id: string, trigger: FlowTrigger, actorId: number): Promise<boolean> {
    try {
      await this.client.update(id, { trigger, updated_by: actorId });
      return true;
    } catch {
      return false;
    }
  }

  async updateActions(id: string, actions: FlowAction[], actorId: number): Promise<boolean> {
    try {
      await this.client.update(id, { actions: JSON.stringify(actions.slice(0, 3)), updated_by: actorId });
      return true;
    } catch {
      return false;
    }
  }

  async verifyState(id: string, state: FlowState): Promise<boolean> {
    const workflow = await this.get(id);
    return workflow?.state === state;
  }

  async emergencyStop(chatId: number, actorId: number): Promise<number> {
    const all = await this.list(chatId, 20);
    let stopped = 0;
    for (const workflow of all) {
      if (workflow.state === "DISABLED") continue;
      if (await this.setState(workflow.id, "DISABLED", actorId)) stopped += 1;
    }
    return stopped;
  }

  async markRun(id: string, runCount: number): Promise<boolean> {
    try {
      await this.client.update(id, { run_count: runCount, last_run_at: new Date().toISOString() });
      return true;
    } catch {
      return false;
    }
  }

  async recordRun(input: { workflowId: string; chatId: number; trigger: FlowTrigger; eventId: string; state: "COMPLETED" | "FAILED" | "SKIPPED" | "UNCERTAIN"; steps: string[]; error?: string }): Promise<boolean> {
    if (!this.runs) return false;
    try {
      await this.runs.create({
        workflow_id: input.workflowId,
        chat_id: input.chatId,
        trigger: input.trigger,
        event_id: input.eventId,
        dedupe_key: dedupeKey(input.workflowId, input.eventId),
        state: input.state,
        steps: JSON.stringify(input.steps.slice(0, 6)),
        error: (input.error ?? "").slice(0, 300),
        at: new Date().toISOString(),
      });
      return true;
    } catch {
      return false;
    }
  }

  async history(workflowId: string, limit = 6): Promise<Array<{ state: string; at: string; error: string; steps: string[] }>> {
    if (!this.runs) return [];
    try {
      const page = await this.runs.filter({ workflow_id: workflowId }, { limit, sort: "-created_date" });
      return (page.items ?? []).map((row) => {
        let steps: string[] = [];
        try {
          const parsed = JSON.parse(String(row.steps ?? "[]"));
          if (Array.isArray(parsed)) steps = parsed.map((s) => String(s));
        } catch {
          steps = [];
        }
        return { state: String(row.state ?? ""), at: String(row.at ?? ""), error: String(row.error ?? ""), steps };
      });
    } catch {
      return [];
    }
  }

  /** True when this exact event already produced a run for this workflow. */
  async alreadyRan(workflowId: string, eventId: string): Promise<boolean> {
    if (!this.runs) return false;
    try {
      const page = await this.runs.filter({ dedupe_key: dedupeKey(workflowId, eventId) }, { limit: 1 });
      return (page.items ?? []).length > 0;
    } catch {
      // Fail closed: an unreadable dedupe store must not allow a possible duplicate execution.
      return true;
    }
  }
}
