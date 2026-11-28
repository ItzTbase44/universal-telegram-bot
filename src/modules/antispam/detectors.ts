// Pure anti-spam detection. No IO, no clock of its own, no network.
//
// Everything here is synchronous and side-effect free apart from the bounded
// in-memory window store, which is passed in so tests can drive it with a fake clock.
// Detection is deliberately separate from enforcement: this file can only describe a
// signal, never act on one.

export interface SpamPolicy {
  floodWindowSeconds: number;
  floodMaxMessages: number;
  duplicateWindowSeconds: number;
  duplicateMaxRepeats: number;
  maxMentions: number;
  maxEmojis: number;
  maxPunctuationRun: number;
  maxChars: number;
  newMemberGraceSeconds: number;
}

export const DEFAULT_SPAM_POLICY: SpamPolicy = {
  floodWindowSeconds: 10,
  floodMaxMessages: 8,
  duplicateWindowSeconds: 60,
  duplicateMaxRepeats: 3,
  maxMentions: 5,
  maxEmojis: 12,
  maxPunctuationRun: 10,
  maxChars: 4000,
  newMemberGraceSeconds: 300,
};

export type RuleKey =
  | "flood" | "duplicate" | "mentions" | "emojis" | "punctuation" | "length" | "new_member";

export interface Finding {
  rule: RuleKey;
  /** How far past the threshold the signal went. Higher means more confident. */
  score: number;
  detail: string;
}

export interface MessageSignal {
  chatId: number;
  userId: number;
  messageId: number;
  text: string;
  mentionCount: number;
  /** Epoch ms the member joined, or null when unknown. */
  joinedAt: number | null;
  at: number;
}

const MAX_TRACKED_KEYS = 4000;

/**
 * Bounded sliding windows held per isolate. This is intentionally not durable:
 * a flood happens inside one process lifetime, and persisting every message would
 * cost a database write per message. Cold starts therefore reset the windows, which
 * can only cause a missed detection, never a false accusation.
 */
export class DetectionState {
  private readonly activity = new Map<string, number[]>();
  private readonly repeats = new Map<string, Array<{ hash: number; at: number }>>();

  private prune(): void {
    for (const map of [this.activity, this.repeats]) {
      while (map.size > MAX_TRACKED_KEYS) {
        const oldest = map.keys().next().value;
        if (oldest === undefined) break;
        map.delete(oldest);
      }
    }
  }

  observe(key: string, at: number, hash: number, policy: SpamPolicy): { flood: number; duplicate: number } {
    const floodFrom = at - policy.floodWindowSeconds * 1000;
    const dupFrom = at - policy.duplicateWindowSeconds * 1000;

    const times = (this.activity.get(key) ?? []).filter((t) => t > floodFrom);
    times.push(at);
    this.activity.set(key, times);

    const hashes = (this.repeats.get(key) ?? []).filter((entry) => entry.at > dupFrom);
    hashes.push({ hash, at });
    this.repeats.set(key, hashes);

    this.prune();
    return {
      flood: times.length,
      duplicate: hashes.filter((entry) => entry.hash === hash).length,
    };
  }

  reset(key?: string): void {
    if (key === undefined) {
      this.activity.clear();
      this.repeats.clear();
      return;
    }
    this.activity.delete(key);
    this.repeats.delete(key);
  }

  size(): number {
    return this.activity.size;
  }
}

/** FNV-1a, 32 bit. Only used to compare messages with each other, never for security. */
export function textHash(text: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash >>> 0;
}

export function countEmojis(text: string): number {
  let count = 0;
  for (const _ of text.match(/\p{Extended_Pictographic}/gu) ?? []) count += 1;
  return count;
}

/** Longest run of the same punctuation character. "!!!!" is 4. */
export function maxPunctuationRun(text: string): number {
  let best = 0;
  let run = 0;
  let previous = "";
  for (const char of text) {
    if (/[!?.,;:~*_\-]/.test(char)) {
      run = char === previous ? run + 1 : 1;
      previous = char;
      if (run > best) best = run;
    } else {
      run = 0;
      previous = "";
    }
  }
  return best;
}

export function countMentions(text: string): number {
  return (text.match(/@[A-Za-z0-9_]{3,}/g) ?? []).length;
}

export function keyFor(chatId: number, userId: number): string {
  return `${chatId}:${userId}`;
}

/**
 * Runs every rule and returns what fired. Empty means the message is clean, which is
 * the path that must stay cheap: no database access, no Telegram call.
 */
export function evaluate(
  signal: MessageSignal,
  policy: SpamPolicy,
  state: DetectionState,
): Finding[] {
  const findings: Finding[] = [];
  const text = signal.text ?? "";

  if (text.length > policy.maxChars) {
    findings.push({ rule: "length", score: text.length - policy.maxChars, detail: `${text.length} chars` });
  }

  const emojis = countEmojis(text);
  if (emojis > policy.maxEmojis) {
    findings.push({ rule: "emojis", score: emojis - policy.maxEmojis, detail: `${emojis} emojis` });
  }

  const run = maxPunctuationRun(text);
  if (run > policy.maxPunctuationRun) {
    findings.push({ rule: "punctuation", score: run - policy.maxPunctuationRun, detail: `run of ${run}` });
  }

  const mentions = Math.max(signal.mentionCount, countMentions(text));
  if (mentions > policy.maxMentions) {
    findings.push({ rule: "mentions", score: mentions - policy.maxMentions, detail: `${mentions} mentions` });
  }

  const windowed = state.observe(keyFor(signal.chatId, signal.userId), signal.at, textHash(text), policy);

  if (windowed.flood > policy.floodMaxMessages) {
    findings.push({
      rule: "flood",
      score: windowed.flood - policy.floodMaxMessages,
      detail: `${windowed.flood} messages in ${policy.floodWindowSeconds}s`,
    });
  }

  if (windowed.duplicate > policy.duplicateMaxRepeats) {
    findings.push({
      rule: "duplicate",
      score: windowed.duplicate - policy.duplicateMaxRepeats,
      detail: `${windowed.duplicate} repeats`,
    });
  }

  // New members get one combined rule: the same signals, but only inside the grace
  // window, and reported separately so a policy can treat them differently.
  if (signal.joinedAt !== null && signal.at - signal.joinedAt < policy.newMemberGraceSeconds * 1000) {
    const burst = findings.filter((f) => f.rule === "flood" || f.rule === "duplicate" || f.rule === "mentions");
    if (burst.length > 0) {
      findings.push({ rule: "new_member", score: burst.length, detail: "inside grace window" });
    }
  }

  return findings;
}

/** The finding most worth reporting, or null when clean. */
export function strongest(findings: Finding[]): Finding | null {
  let best: Finding | null = null;
  for (const finding of findings) {
    if (best === null || finding.score > best.score) best = finding;
  }
  return best;
}
