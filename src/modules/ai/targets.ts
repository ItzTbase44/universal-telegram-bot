// NEXUS AI PRO — centralized authorized target resolution.
//
// A language model may mention a community by name. It may never decide which chat id that means.
// This module is the only place a chat id is derived for an AI action: it searches the real
// directory, requires an unambiguous match, checks current permissions, and refuses anything else.
import type { BotDeps } from "../../types";

export interface DirectoryEntry {
  chatId: number;
  title: string;
  kind: "group" | "channel";
  status: string;
  permissionsOk: boolean;
}

export interface ResolveRequest {
  deps: BotDeps;
  /** The caller's own words. Names are matched against them, never parsed out of a model answer. */
  text: string;
  /** Which side of an action the target is: a forwarding source, a destination, or a scope. */
  role: "source" | "destination" | "scope";
  /** A chat id the model or user supplied. Accepted only when the directory confirms it. */
  claimedId?: unknown;
  /** Chat where the request was typed, used for "this group" phrasing. */
  currentChatId?: number | null;
}

export type ResolveOutcome =
  | { status: "resolved"; target: DirectoryEntry; how: string }
  | { status: "ambiguous"; candidates: DirectoryEntry[]; reason: string }
  | { status: "unresolved"; reason: string };

const THIS_WORDS = ["this group", "this channel", "ei group", "ei channel", "এই গ্রুপ", "هذه المجموعة", "here", "ekhane"];

export async function loadDirectory(deps: BotDeps): Promise<DirectoryEntry[]> {
  const groups = await deps.groups.listGroups(50).catch(() => []);
  const channels = await deps.channels.list(50).catch(() => []);
  return [
    ...groups.map((group) => ({
      chatId: Number(group.chatId),
      title: String(group.title ?? ""),
      kind: "group" as const,
      status: String(group.status ?? "ACTIVE"),
      permissionsOk: group.permissionsOk !== false,
    })),
    ...channels.map((channel) => ({
      chatId: Number(channel.chatId),
      title: String(channel.title ?? ""),
      kind: "channel" as const,
      status: String(channel.status ?? "ACTIVE"),
      permissionsOk: true,
    })),
  ].filter((entry) => Number.isFinite(entry.chatId) && entry.chatId !== 0);
}

/**
 * Scores how well a title matches the caller's words. Direct containment scores highest; otherwise
 * every significant word of the title must appear, which lets "Itz Adda" match a title written as
 * "Itz Adda Channel" without letting "adda" match half the directory.
 */
function matchScore(haystack: string, title: string): number {
  const needle = title.trim().toLowerCase();
  if (needle.length < 3) return 0;
  if (haystack.includes(needle)) return needle.length + 10;
  const words = needle.split(/\s+/).filter((word) => word.length >= 3);
  if (words.length === 0) return 0;
  const hits = words.filter((word) => haystack.includes(word)).length;
  if (hits === words.length) return words.join("").length;
  return 0;
}

/** Stored status casing is not guaranteed, so compare case-insensitively. */
function isActive(status: string): boolean {
  return status.trim().toUpperCase() === "ACTIVE";
}

/**
 * Resolves a target. Order: an exact directory id, then "this chat", then a unique title mention.
 * An ambiguous mention is returned as candidates for inline selection, never guessed.
 */
export async function resolveTarget(request: ResolveRequest): Promise<ResolveOutcome> {
  const directory = await loadDirectory(request.deps);
  if (directory.length === 0) {
    return { status: "unresolved", reason: "no community is registered with this bot yet" };
  }
  const text = request.text.toLowerCase();

  // 1. A numeric id is only a candidate: the directory decides whether it exists and is authorized.
  const claimed = Number(String(request.claimedId ?? "").trim());
  // A zero or empty id is a model placeholder, not a claim: fall through to name resolution. A real
  // non-zero id must exist in the directory or the request is refused outright.
  const hasClaim = String(request.claimedId ?? "").trim() !== "" && Number.isFinite(claimed) && claimed !== 0;
  if (hasClaim) {
    const known = directory.find((entry) => entry.chatId === claimed);
    if (!known) return { status: "unresolved", reason: "that id is not a community this bot administers" };
    if (!isActive(known.status)) return { status: "unresolved", reason: `${known.title} is not active` };
    if (!known.permissionsOk) return { status: "unresolved", reason: `the bot is missing permissions in ${known.title}` };
    return { status: "resolved", target: known, how: "directory id" };
  }

  // 2. "This group" phrasing resolves only to the chat the request came from.
  if (request.currentChatId && THIS_WORDS.some((word) => text.includes(word))) {
    const here = directory.find((entry) => entry.chatId === request.currentChatId);
    if (here) return { status: "resolved", target: here, how: "current chat" };
  }

  // 3. A title mentioned in the caller's words. Duplicates must be chosen, never guessed.
  const scored = directory
    .map((entry) => ({ entry, score: matchScore(text, entry.title) }))
    .filter((candidate) => candidate.score > 0);
  if (scored.length === 0) {
    return { status: "unresolved", reason: "I could not match that to a community this bot administers" };
  }
  const best = Math.max(...scored.map((candidate) => candidate.score));
  const matched = scored.filter((candidate) => candidate.score === best).map((candidate) => candidate.entry);
  const usable = matched.filter((entry) => isActive(entry.status) && entry.permissionsOk);
  if (usable.length === 0) {
    return { status: "unresolved", reason: `${matched[0]!.title} is not available for this action right now` };
  }
  // Several matches stay ambiguous even when the titles are identical: two communities with the same
  // name are exactly the case a person must choose, never a coin flip.
  if (usable.length > 1) {
    const sameRole = request.role === "destination" ? usable.filter((entry) => entry.kind === "channel") : usable;
    if (sameRole.length === 1) return { status: "resolved", target: sameRole[0]!, how: "unique role match" };
    return {
      status: "ambiguous",
      candidates: sameRole.slice(0, 6),
      reason: "more than one community matches that name",
    };
  }
  return { status: "resolved", target: usable[0]!, how: "title match" };
}

/** Re-checks a stored target at execution time: it must still exist, be active and be permitted. */
export async function revalidateTarget(
  deps: BotDeps,
  chatId: number,
  role: ResolveRequest["role"],
): Promise<{ ok: boolean; target: DirectoryEntry | null; reason: string }> {
  const directory = await loadDirectory(deps);
  const entry = directory.find((candidate) => candidate.chatId === chatId);
  if (!entry) return { ok: false, target: null, reason: "that community is no longer registered with this bot" };
  if (!isActive(entry.status)) return { ok: false, target: entry, reason: `${entry.title} is no longer active` };
  if (!entry.permissionsOk) return { ok: false, target: entry, reason: `the bot no longer has the required permissions in ${entry.title}` };
  if (role === "destination" && entry.kind !== "channel" && entry.kind !== "group") {
    return { ok: false, target: entry, reason: "that destination is not a channel or group" };
  }
  return { ok: true, target: entry, reason: "" };
}

export interface RuleEntry {
  routeId: string;
  name: string;
  enabled: boolean;
  sourceChatId: number;
  destChatId: number;
}

export type RuleOutcome =
  | { status: "resolved"; rule: RuleEntry; how: string }
  | { status: "ambiguous"; candidates: RuleEntry[]; reason: string }
  | { status: "unresolved"; reason: string };

/**
 * Resolves a forwarding rule the same way a community is resolved: an id or name is only a claim,
 * the stored routes decide. Rule ids are never taken from model output on trust.
 */
export async function resolveRule(
  deps: BotDeps,
  input: { text: string; claimedId?: unknown },
): Promise<RuleOutcome> {
  const routes = await deps.forwardRoutes.all(100).catch(() => []);
  const rules: RuleEntry[] = routes.map((route) => ({
    routeId: String(route.routeId),
    name: String(route.name ?? ""),
    enabled: Boolean(route.enabled),
    sourceChatId: Number(route.sourceChatId),
    destChatId: Number(route.destChatId),
  }));
  if (rules.length === 0) return { status: "unresolved", reason: "no forwarding rule exists yet" };

  const claimed = String(input.claimedId ?? "").trim().toLowerCase();
  if (claimed !== "") {
    const exact = rules.find((rule) => rule.routeId.toLowerCase() === claimed);
    if (!exact) return { status: "unresolved", reason: "that rule id does not exist" };
    return { status: "resolved", rule: exact, how: "rule id" };
  }

  const text = input.text.toLowerCase();
  const byId = rules.filter((rule) => rule.routeId.length >= 2 && new RegExp(`\\b${rule.routeId.toLowerCase()}\\b`).test(text));
  if (byId.length === 1) return { status: "resolved", rule: byId[0]!, how: "rule id in text" };
  const byName = rules.filter((rule) => rule.name.length >= 3 && text.includes(rule.name.toLowerCase()));
  const candidates = byId.length > 1 ? byId : byName;
  if (candidates.length === 0) return { status: "unresolved", reason: "I could not match that to a forwarding rule" };
  if (candidates.length > 1) return { status: "ambiguous", candidates: candidates.slice(0, 6), reason: "more than one rule matches" };
  return { status: "resolved", rule: candidates[0]!, how: "rule name" };
}
