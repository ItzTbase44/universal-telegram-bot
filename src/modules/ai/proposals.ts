// NEXUS AI PRO — confirmed Copilot execution.
//
// A proposal is data, never an instruction. The model may only name a capability from this registry
// with arguments that pass strict server validation. Nothing runs until the requesting user confirms,
// and permission is re-checked at execution time, so a revoked permission cannot be spent later.
import type { BotDeps } from "../../types";
import { StudioRepository } from "../../lib/studio";
import { SupportRepository } from "../../lib/support";
import { resolveRule, resolveTarget, revalidateTarget, type DirectoryEntry, type RuleEntry } from "./targets";

export interface ProposalClient {
  filter(query: Record<string, unknown>, options?: { limit?: number; sort?: string }): Promise<{ items?: Array<Record<string, unknown>> }>;
  create(data: Record<string, unknown>): Promise<Record<string, unknown>>;
  update(id: string, data: Record<string, unknown>): Promise<Record<string, unknown>>;
}

export interface ProposalRow {
  id: string;
  proposalId: string;
  userId: number;
  chatId: number | null;
  conversationId: string;
  capabilityId: string;
  engine: string;
  targetChatId: number | null;
  args: Record<string, unknown>;
  argsHash: string;
  risk: string;
  state: string;
  createdAt: string;
  expiresAt: string;
  journalRef: string;
  idempotencyKey: string;
  result: Record<string, unknown> | null;
  note: string;
}

const TTL_MS = 10 * 60 * 1000;

function nowIso(): string {
  return new Date().toISOString();
}

function proposalId(): string {
  return `p${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

/** Stable, order-independent hash of the arguments, so an altered proposal cannot be confirmed. */
export function hashArgs(args: Record<string, unknown>): string {
  const keys = Object.keys(args).sort();
  const text = keys.map((key) => `${key}=${String(args[key])}`).join("|");
  let hash = 5381;
  for (let index = 0; index < text.length; index += 1) {
    hash = ((hash << 5) + hash + text.charCodeAt(index)) >>> 0;
  }
  return hash.toString(16);
}

export function mapProposal(row: Record<string, unknown>): ProposalRow {
  let args: Record<string, unknown> = {};
  try {
    args = JSON.parse(String(row.args_json ?? "{}")) as Record<string, unknown>;
  } catch {
    args = {};
  }
  let result: Record<string, unknown> | null = null;
  try {
    result = row.result_json ? (JSON.parse(String(row.result_json)) as Record<string, unknown>) : null;
  } catch {
    result = null;
  }
  return {
    id: String(row.id ?? ""),
    proposalId: String(row.proposal_id ?? ""),
    userId: Number(row.user_id ?? 0),
    chatId: row.chat_id == null ? null : Number(row.chat_id),
    conversationId: String(row.conversation_id ?? ""),
    capabilityId: String(row.capability_id ?? ""),
    engine: String(row.engine ?? ""),
    targetChatId: row.target_chat_id == null ? null : Number(row.target_chat_id),
    args,
    argsHash: String(row.args_hash ?? ""),
    risk: String(row.risk ?? "write"),
    state: String(row.state ?? "PENDING"),
    createdAt: String(row.created_at ?? ""),
    expiresAt: String(row.expires_at ?? ""),
    journalRef: String(row.journal_ref ?? ""),
    idempotencyKey: String(row.idempotency_key ?? ""),
    result,
    note: String(row.note ?? ""),
  };
}

export interface ExecuteContext {
  deps: BotDeps;
  userId: number;
  chatId: number | null;
  isOwner: boolean;
}

export interface CapabilitySpec {
  id: string;
  engine: string;
  label: string;
  permission: "relay.manage" | "flow.manage" | "studio.publish" | "support.manage" | "vault.manage";
  risk: "write";
  /** Required string/number fields, validated before a proposal is stored. */
  required: string[];
  /** Fields that hold a chat id. Only the resolver may fill these. */
  targets: Array<{ field: string; role: "source" | "destination" | "scope" }>;
  /** Fields that hold a forwarding rule id, resolved from stored routes. */
  ruleFields?: string[];
  /** Human-readable preview lines. */
  preview: (args: Record<string, unknown>) => string[];
  execute: (ctx: ExecuteContext, args: Record<string, unknown>) => Promise<{ ok: boolean; detail: string; ref?: string }>;
}

function asText(value: unknown, max = 500): string {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

function asNumber(value: unknown): number | null {
  const parsed = typeof value === "number" ? value : Number(String(value ?? "").trim());
  return Number.isFinite(parsed) && parsed !== 0 ? parsed : null;
}

/**
 * The only write capabilities an AI proposal may reach. Every one creates a draft, a disabled
 * resource or a ticket: nothing here publishes, bans, deletes, grants privilege or activates
 * automation, because those paths stay behind their own explicit commands.
 */
export const PROPOSAL_CAPABILITIES: CapabilitySpec[] = [
  {
    id: "relay.pause",
    engine: "RELAY",
    label: "Pause a forwarding rule",
    permission: "relay.manage",
    risk: "write",
    required: ["routeId"],
    targets: [],
    ruleFields: ["routeId"],
    preview: (args) => [`rule: ${String(args.routeId)}`, "state after this action: DISABLED"],
    execute: async (ctx, args) => {
      const routeId = asText(args.routeId, 40);
      if (routeId === "") return { ok: false, detail: "no rule was identified" };
      const route = await ctx.deps.forwardRoutes.byRouteId(routeId).catch(() => null);
      if (!route) return { ok: false, detail: "that rule no longer exists" };
      if (!route.enabled) return { ok: true, detail: `rule ${routeId} was already disabled`, ref: routeId };
      const patched = await ctx.deps.forwardRoutes.patch(routeId, { enabled: false }, ctx.userId);
      if (!patched) return { ok: false, detail: "the rule could not be updated" };
      return { ok: true, detail: `rule ${routeId} is now DISABLED`, ref: routeId };
    },
  },
  {
    id: "relay.create_paused",
    engine: "RELAY",
    label: "Create a forwarding rule (starts paused)",
    permission: "relay.manage",
    risk: "write",
    required: ["sourceChatId", "destChatId", "name"],
    targets: [{ field: "sourceChatId", role: "source" }, { field: "destChatId", role: "destination" }],
    preview: (args) => [
      `source: ${String(args.sourceChatId)}`,
      `destination: ${String(args.destChatId)}`,
      `name: ${String(args.name)}`,
      "state after creation: DISABLED (a rule never activates itself)",
    ],
    execute: async (ctx, args) => {
      const sourceChatId = asNumber(args.sourceChatId);
      const destChatId = asNumber(args.destChatId);
      const name = asText(args.name, 60);
      if (sourceChatId === null || destChatId === null || name === "") {
        return { ok: false, detail: "source, destination and name are all required" };
      }
      const source = await ctx.deps.groups.getGroup(sourceChatId).catch(() => null);
      if (!source) return { ok: false, detail: "the source community is not registered with this bot" };
      const route = await ctx.deps.forwardRoutes.create({
        sourceChatId,
        sourceChatType: "supergroup",
        destChatId,
        destChatType: "channel",
        name,
        by: ctx.userId,
      });
      if (!route) return { ok: false, detail: "the rule could not be stored" };
      return { ok: true, detail: `rule ${route.routeId} stored as DISABLED`, ref: route.routeId };
    },
  },
  {
    id: "flow.create_disabled",
    engine: "FLOW",
    label: "Create an automation (starts disabled)",
    permission: "flow.manage",
    risk: "write",
    required: ["chatId", "name", "keyword"],
    targets: [{ field: "chatId", role: "scope" }],
    preview: (args) => [
      `community: ${String(args.chatId)}`,
      `name: ${String(args.name)}`,
      `trigger: new message containing "${String(args.keyword)}"`,
      "state after creation: DISABLED",
    ],
    execute: async (ctx, args) => {
      const chatId = asNumber(args.chatId);
      const name = asText(args.name, 60);
      const keyword = asText(args.keyword, 60);
      if (chatId === null || name === "" || keyword === "") {
        return { ok: false, detail: "community, name and keyword are all required" };
      }
      const group = await ctx.deps.groups.getGroup(chatId).catch(() => null);
      if (!group) return { ok: false, detail: "that community is not registered with this bot" };
      const workflow = await ctx.deps.flow.create({
        chatId,
        name,
        trigger: "message",
        conditions: { keywords: [keyword] },
        actions: [],
        actorId: ctx.userId,
      } as unknown as Parameters<typeof ctx.deps.flow.create>[0]);
      if (!workflow) return { ok: false, detail: "the automation could not be stored" };
      return { ok: true, detail: `automation "${name}" stored as DISABLED with no actions`, ref: String(workflow.id ?? "") };
    },
  },
  {
    id: "studio.create_draft",
    engine: "STUDIO",
    label: "Prepare a Studio draft",
    permission: "studio.publish",
    risk: "write",
    required: ["destChatId", "body"],
    targets: [{ field: "destChatId", role: "destination" }],
    preview: (args) => [
      `destination: ${String(args.destChatId)}`,
      `title: ${String(args.title ?? "(none)")}`,
      `body: ${asText(args.body, 200)}`,
      "this creates a DRAFT only; publishing is a separate confirmed action",
    ],
    execute: async (ctx, args) => {
      const destChatId = asNumber(args.destChatId);
      const body = asText(args.body, 4000);
      if (destChatId === null || body === "") return { ok: false, detail: "destination and body are required" };
      if (!ctx.deps.studio) return { ok: false, detail: "the studio store is unavailable" };
      const draft = await new StudioRepository(ctx.deps.studio).createDraft({ actorId: ctx.userId, body, destChatId, title: asText(args.title, 120) });
      if (!draft) return { ok: false, detail: "the draft could not be stored" };
      return { ok: true, detail: "draft stored, not published", ref: String(draft.id ?? "") };
    },
  },
  {
    id: "support.create_ticket",
    engine: "SUPPORT",
    label: "Open a support ticket",
    permission: "support.manage",
    risk: "write",
    required: ["subject", "body"],
    targets: [],
    preview: (args) => [`subject: ${asText(args.subject, 120)}`, `body: ${asText(args.body, 200)}`],
    execute: async (ctx, args) => {
      const subject = asText(args.subject, 120);
      const body = asText(args.body, 2000);
      if (subject === "" || body === "") return { ok: false, detail: "subject and body are required" };
      if (!ctx.deps.support) return { ok: false, detail: "the support store is unavailable" };
      const ticket = await new SupportRepository(ctx.deps.support).create({ userId: ctx.userId, subject, body });
      if (!ticket) return { ok: false, detail: "the ticket could not be stored" };
      return { ok: true, detail: `ticket ${String(ticket.id).slice(0, 8)} opened`, ref: String(ticket.id) };
    },
  },
];

export function findCapability(id: string): CapabilitySpec | null {
  return PROPOSAL_CAPABILITIES.find((capability) => capability.id === id) ?? null;
}

export const PROPOSAL_IDS = PROPOSAL_CAPABILITIES.map((capability) => capability.id);

export interface CreateResult {
  ok: boolean;
  proposal: ProposalRow | null;
  reason: string;
  /** Populated when several communities match: the user must choose, nothing is executable yet. */
  candidates: DirectoryEntry[];
  /** Populated when several forwarding rules match, for the same reason. */
  ruleCandidates: RuleEntry[];
}

/** Validates a capability and its arguments, then stores a PENDING proposal. */
export async function createProposal(
  deps: BotDeps,
  input: {
    client: ProposalClient | undefined;
    userId: number;
    chatId: number | null;
    conversationId: string;
    capabilityId: string;
    args: Record<string, unknown>;
    /** The caller's own words: the only source the target resolver reads names from. */
    text?: string;
  },
): Promise<CreateResult> {
  const capability = findCapability(input.capabilityId);
  if (!capability) return { ok: false, proposal: null, reason: "that capability is not executable by the assistant", candidates: [], ruleCandidates: [] };
  if (!input.client) return { ok: false, proposal: null, reason: "the proposal store is unavailable", candidates: [], ruleCandidates: [] };

  const args: Record<string, unknown> = {};
  for (const field of capability.required) args[field] = input.args[field];
  if (input.args.title !== undefined) args.title = asText(input.args.title, 120);

  // Targets come from the resolver, never from the model. A model-supplied id is only a claim that
  // the directory has to confirm; an unresolvable or ambiguous target stops the proposal here.
  for (const target of capability.targets) {
    const resolved = await resolveTarget({
      deps,
      text: input.text ?? "",
      role: target.role,
      claimedId: input.args[target.field],
      currentChatId: input.chatId,
    });
    if (resolved.status === "ambiguous") {
      return {
        ok: false,
        proposal: null,
        reason: resolved.reason,
        candidates: resolved.candidates,
        ruleCandidates: [],
      };
    }
    if (resolved.status === "unresolved") {
      return { ok: false, proposal: null, reason: resolved.reason, candidates: [], ruleCandidates: [] };
    }
    args[target.field] = resolved.target.chatId;
  }

  for (const field of capability.ruleFields ?? []) {
    const resolvedRule = await resolveRule(deps, { text: input.text ?? "", claimedId: input.args[field] });
    if (resolvedRule.status === "ambiguous") {
      return { ok: false, proposal: null, reason: resolvedRule.reason, candidates: [], ruleCandidates: resolvedRule.candidates };
    }
    if (resolvedRule.status === "unresolved") {
      return { ok: false, proposal: null, reason: resolvedRule.reason, candidates: [], ruleCandidates: [] };
    }
    args[field] = resolvedRule.rule.routeId;
  }

  for (const field of capability.required) {
    const value = args[field];
    if (value === undefined || value === null || String(value).trim() === "" || (field.endsWith("ChatId") && Number(value) === 0)) {
      return { ok: false, proposal: null, reason: `the request is missing ${field}`, candidates: [], ruleCandidates: [] };
    }
  }
  const createdAt = nowIso();
  const expiresAt = new Date(Date.now() + TTL_MS).toISOString();
  const id = proposalId();
  try {
    const row = await input.client.create({
      proposal_id: id,
      user_id: input.userId,
      chat_id: input.chatId,
      conversation_id: input.conversationId,
      capability_id: capability.id,
      engine: capability.engine,
      target_chat_id: asNumber(args.destChatId ?? args.chatId ?? args.sourceChatId),
      args_json: JSON.stringify(args),
      args_hash: hashArgs(args),
      risk: capability.risk,
      state: "PENDING",
      created_at: createdAt,
      expires_at: expiresAt,
      idempotency_key: `${capability.id}:${input.userId}:${hashArgs(args)}`,
    });
    return { ok: true, proposal: mapProposal(row as Record<string, unknown>), reason: "", candidates: [], ruleCandidates: [] };
  } catch {
    return { ok: false, proposal: null, reason: "the proposal could not be stored", candidates: [], ruleCandidates: [] };
  }
}

/**
 * Stores a proposal that still needs a target choice. It is not executable: the state is
 * NEEDS_TARGET, and binding a target recomputes the argument hash before it can become PENDING.
 */
export async function createPendingTarget(
  client: ProposalClient | undefined,
  input: {
    userId: number;
    chatId: number | null;
    conversationId: string;
    capabilityId: string;
    args: Record<string, unknown>;
  },
): Promise<ProposalRow | null> {
  const capability = findCapability(input.capabilityId);
  if (!client || !capability) return null;
  const args: Record<string, unknown> = {};
  for (const field of capability.required) args[field] = input.args[field];
  if (input.args.title !== undefined) args.title = asText(input.args.title, 120);
  const id = proposalId();
  try {
    const row = await client.create({
      proposal_id: id,
      user_id: input.userId,
      chat_id: input.chatId,
      conversation_id: input.conversationId,
      capability_id: capability.id,
      engine: capability.engine,
      args_json: JSON.stringify(args),
      args_hash: hashArgs(args),
      risk: capability.risk,
      state: "NEEDS_TARGET",
      created_at: nowIso(),
      expires_at: new Date(Date.now() + TTL_MS).toISOString(),
      idempotency_key: `${capability.id}:${input.userId}:${hashArgs(args)}`,
    });
    return mapProposal(row as Record<string, unknown>);
  } catch {
    return null;
  }
}

/** Binds a chosen community to a NEEDS_TARGET proposal and makes it confirmable. */
export async function bindTarget(
  deps: BotDeps,
  client: ProposalClient | undefined,
  input: { proposalId: string; userId: number; chatId: number },
): Promise<{ ok: boolean; proposal: ProposalRow | null; reason: string }> {
  if (!client) return { ok: false, proposal: null, reason: "the proposal store is unavailable" };
  const proposal = await loadProposal(client, input.proposalId);
  if (!proposal) return { ok: false, proposal: null, reason: "that proposal does not exist" };
  if (proposal.userId !== input.userId) return { ok: false, proposal: null, reason: "this proposal belongs to another user" };
  if (proposal.state !== "NEEDS_TARGET") return { ok: false, proposal: null, reason: `this proposal is ${proposal.state.toLowerCase()}` };
  const capability = findCapability(proposal.capabilityId);
  if (!capability) return { ok: false, proposal: null, reason: "that capability is no longer executable" };
  const role = capability.targets[0]?.role ?? "scope";
  const resolved = await resolveTarget({ deps, text: "", role, claimedId: input.chatId, currentChatId: input.chatId });
  if (resolved.status !== "resolved") {
    return { ok: false, proposal: null, reason: resolved.status === "ambiguous" ? resolved.reason : resolved.reason };
  }
  const args = { ...proposal.args };
  for (const target of capability.targets) args[target.field] = resolved.target.chatId;
  const updated: ProposalRow = { ...proposal, args, argsHash: hashArgs(args), state: "PENDING" };
  const saved = await patchProposal(client, proposal, {
    args_json: JSON.stringify(args),
    args_hash: updated.argsHash,
    state: "PENDING",
    target_chat_id: resolved.target.chatId,
    note: `target bound to ${resolved.target.title}`,
  });
  return saved
    ? { ok: true, proposal: updated, reason: "" }
    : { ok: false, proposal: null, reason: "the proposal could not be updated" };
}

export async function loadProposal(client: ProposalClient | undefined, id: string): Promise<ProposalRow | null> {
  if (!client) return null;
  try {
    const page = await client.filter({ proposal_id: id }, { limit: 1 });
    const row = (page.items ?? [])[0];
    return row ? mapProposal(row) : null;
  } catch {
    return null;
  }
}

async function patchProposal(client: ProposalClient, row: ProposalRow, patch: Record<string, unknown>): Promise<boolean> {
  try {
    await client.update(row.id, patch);
    return true;
  } catch {
    return false;
  }
}

export interface ConfirmResult {
  ok: boolean;
  state: string;
  detail: string;
  journalRef: string;
}

/**
 * Confirms and executes one proposal. Every guard runs before the side effect: identity, state,
 * expiry, argument integrity, permission at execution time, and journal replay protection.
 */
export async function confirmProposal(
  deps: BotDeps,
  input: {
    client: ProposalClient | undefined;
    proposalId: string;
    userId: number;
    isOwner: boolean;
    can: (permission: string) => boolean;
    updateId?: number | null;
  },
): Promise<ConfirmResult> {
  const client = input.client;
  if (!client) return { ok: false, state: "FAILED", detail: "the proposal store is unavailable", journalRef: "" };
  const proposal = await loadProposal(client, input.proposalId);
  if (!proposal) return { ok: false, state: "FAILED", detail: "that proposal does not exist", journalRef: "" };
  if (proposal.userId !== input.userId) {
    return { ok: false, state: proposal.state, detail: "this proposal belongs to another user", journalRef: "" };
  }
  if (proposal.state !== "PENDING") {
    return { ok: false, state: proposal.state, detail: `this proposal is already ${proposal.state.toLowerCase()}`, journalRef: proposal.journalRef };
  }
  if (Date.parse(proposal.expiresAt) <= Date.now()) {
    await patchProposal(client, proposal, { state: "EXPIRED", note: "expired before confirmation" });
    return { ok: false, state: "EXPIRED", detail: "this proposal expired, ask again for a fresh one", journalRef: "" };
  }
  if (hashArgs(proposal.args) !== proposal.argsHash) {
    await patchProposal(client, proposal, { state: "CANCELLED", note: "arguments changed after the proposal was stored" });
    return { ok: false, state: "CANCELLED", detail: "the stored proposal was altered, so it was refused", journalRef: "" };
  }
  const capability = findCapability(proposal.capabilityId);
  if (!capability) return { ok: false, state: "FAILED", detail: "that capability is no longer executable", journalRef: "" };
  for (const field of capability.ruleFields ?? []) {
    const routeId = String(proposal.args[field] ?? "");
    const stillThere = await deps.forwardRoutes.byRouteId(routeId).catch(() => null);
    if (!stillThere) {
      await patchProposal(client, proposal, { state: "CANCELLED", note: `rule ${routeId} no longer exists` });
      return { ok: false, state: "CANCELLED", detail: `rule ${routeId} no longer exists`, journalRef: "" };
    }
  }
  for (const target of capability.targets) {
    const chatId = Number(proposal.args[target.field] ?? 0);
    if (!Number.isFinite(chatId) || chatId === 0) {
      await patchProposal(client, proposal, { state: "CANCELLED", note: `target ${target.field} was never resolved` });
      return { ok: false, state: "CANCELLED", detail: "the stored target is not valid, so nothing ran", journalRef: "" };
    }
    const stillValid = await revalidateTarget(deps, chatId, target.role);
    if (!stillValid.ok) {
      await patchProposal(client, proposal, { state: "CANCELLED", note: stillValid.reason });
      return { ok: false, state: "CANCELLED", detail: stillValid.reason, journalRef: "" };
    }
  }
  if (!input.can(capability.permission)) {
    await patchProposal(client, proposal, { state: "CANCELLED", note: `permission ${capability.permission} is no longer held` });
    return { ok: false, state: "CANCELLED", detail: `you no longer hold ${capability.permission}`, journalRef: "" };
  }

  await patchProposal(client, proposal, { state: "EXECUTING" });
  const journalRef = `ai:${proposal.proposalId}`;
  const outcome = await deps.journal.run(
    {
      actionRef: journalRef,
      updateId: input.updateId ?? null,
      actorId: input.userId,
      chatId: proposal.chatId,
      engine: capability.engine,
      actionType: capability.id,
      args: proposal.args,
      risk: "material",
      authStatus: input.isOwner ? "super_owner" : "permission",
      idempotencyKey: proposal.idempotencyKey || journalRef,
    },
    () => capability.execute({ deps, userId: input.userId, chatId: proposal.chatId, isOwner: input.isOwner }, proposal.args),
  );

  const value = outcome.ok ? outcome.value : undefined;
  const failure = outcome.ok ? "" : outcome.error;
  const state = outcome.ok && value?.ok ? "COMPLETED" : !outcome.ok && outcome.state === "UNCERTAIN" ? "UNCERTAIN" : "FAILED";
  await patchProposal(client, proposal, {
    state,
    executed_at: nowIso(),
    journal_ref: journalRef,
    result_json: JSON.stringify(value ?? {}),
    note: value?.detail ?? failure ?? "",
  });
  return {
    ok: state === "COMPLETED",
    state,
    detail: value?.detail ?? failure ?? "the action did not complete",
    journalRef,
  };
}

export async function cancelProposal(
  client: ProposalClient | undefined,
  proposalId: string,
  userId: number,
): Promise<{ ok: boolean; detail: string }> {
  if (!client) return { ok: false, detail: "the proposal store is unavailable" };
  const proposal = await loadProposal(client, proposalId);
  if (!proposal) return { ok: false, detail: "that proposal does not exist" };
  if (proposal.userId !== userId) return { ok: false, detail: "this proposal belongs to another user" };
  if (proposal.state !== "PENDING") return { ok: false, detail: `this proposal is already ${proposal.state.toLowerCase()}` };
  const saved = await patchProposal(client, proposal, { state: "CANCELLED", note: "cancelled by the requester" });
  return { ok: saved, detail: saved ? "cancelled" : "the proposal could not be updated" };
}
