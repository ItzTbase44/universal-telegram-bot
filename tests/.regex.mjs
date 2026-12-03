// src/modules/filters/safe-regex.ts
var MAX_PATTERN_LENGTH = 200;
var MAX_INPUT_LENGTH = 1e3;
var MAX_COMPILED = 200;
var ALLOWED_FLAGS = "imsu";
function validateRegex(source, flags = "") {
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
var cache = /* @__PURE__ */ new Map();
function compileRegex(source, flags = "") {
  const key = `${flags}\0${source}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const check = validateRegex(source, flags);
  if (!check.ok) return null;
  try {
    const compiled = new RegExp(source, flags);
    if (cache.size >= MAX_COMPILED) {
      const oldest = cache.keys().next().value;
      if (oldest !== void 0) cache.delete(oldest);
    }
    cache.set(key, compiled);
    return compiled;
  } catch {
    return null;
  }
}
function safeTest(regex, input) {
  const bounded = input.length > MAX_INPUT_LENGTH ? input.slice(0, MAX_INPUT_LENGTH) : input;
  try {
    regex.lastIndex = 0;
    return regex.test(bounded);
  } catch {
    return false;
  }
}
var REGEX_LIMITS = { MAX_PATTERN_LENGTH, MAX_INPUT_LENGTH, MAX_COMPILED };
export {
  REGEX_LIMITS,
  compileRegex,
  safeTest,
  validateRegex
};
