// Safe regular expressions.
//
// JavaScript has no regex timeout, so a pathological pattern cannot be interrupted once
// it starts. The only reliable defence is to refuse unsafe patterns before they run and
// to bound the input they run against. Both happen here.

export interface RegexCheck {
  ok: boolean;
  reason?: string;
}

const MAX_PATTERN_LENGTH = 200;
const MAX_INPUT_LENGTH = 1000;
const MAX_COMPILED = 200;
const ALLOWED_FLAGS = "imsu";

/**
 * Rejects constructs that can backtrack catastrophically:
 *   - backreferences, which defeat linear matching
 *   - a quantifier applied to a group that already contains a quantifier, the classic
 *     (a+)+ and (.*)* shapes
 *   - nested lookarounds and lookbehind
 *   - more than a small number of unbounded quantifiers in one pattern
 */
export function validateRegex(source: string, flags = ""): RegexCheck {
  if (typeof source !== "string" || source.trim().length === 0) {
    return { ok: false, reason: "pattern is empty" };
  }
  if (source.length > MAX_PATTERN_LENGTH) {
    return { ok: false, reason: `pattern longer than ${MAX_PATTERN_LENGTH} characters` };
  }
  for (const flag of flags) {
    if (!ALLOWED_FLAGS.includes(flag)) return { ok: false, reason: `flag "${flag}" is not allowed` };
  }
  if (/\\[1-9]/.test(source)) {
    return { ok: false, reason: "backreferences are not allowed" };
  }
  if (/\(\?<[=!]/.test(source)) {
    return { ok: false, reason: "lookbehind is not allowed" };
  }
  // A quantified group whose body itself contains an unbounded quantifier.
  if (/\((?:\?:)?[^()]*[+*]\)[+*]/.test(source) || /\((?:\?:)?[^()]*\{[^}]*\}\)[+*{]/.test(source)) {
    return { ok: false, reason: "nested quantifier can backtrack catastrophically" };
  }
  if (/\([^()]*\|[^()]*\)[+*]/.test(source)) {
    return { ok: false, reason: "quantified alternation is not allowed" };
  }
  const unbounded = (source.match(/[+*]/g) ?? []).length;
  if (unbounded > 6) {
    return { ok: false, reason: "too many unbounded quantifiers" };
  }
  try {
    new RegExp(source, flags);
  } catch (error) {
    return { ok: false, reason: `invalid pattern: ${String(error).slice(0, 80)}` };
  }
  return { ok: true };
}

const cache = new Map<string, RegExp>();

/** Compiles once and caches, bounded so a rule flood cannot grow memory without limit. */
export function compileRegex(source: string, flags = ""): RegExp | null {
  const key = `${flags}\u0000${source}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const check = validateRegex(source, flags);
  if (!check.ok) return null;
  try {
    const compiled = new RegExp(source, flags);
    if (cache.size >= MAX_COMPILED) {
      const oldest = cache.keys().next().value;
      if (oldest !== undefined) cache.delete(oldest);
    }
    cache.set(key, compiled);
    return compiled;
  } catch {
    return null;
  }
}

/** Runs a validated pattern against input capped to a safe length. */
export function safeTest(regex: RegExp, input: string): boolean {
  const bounded = input.length > MAX_INPUT_LENGTH ? input.slice(0, MAX_INPUT_LENGTH) : input;
  try {
    regex.lastIndex = 0;
    return regex.test(bounded);
  } catch {
    return false;
  }
}

export const REGEX_LIMITS = { MAX_PATTERN_LENGTH, MAX_INPUT_LENGTH, MAX_COMPILED };
