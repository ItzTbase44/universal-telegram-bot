// src/modules/filters/text.ts
function normalize(text) {
  return text.toLowerCase().replace(/[\u200B-\u200D\uFEFF]/g, "").replace(/\s+/g, " ").trim();
}
function containsKeyword(text, keyword) {
  const haystack = normalize(text);
  const needle = normalize(keyword);
  if (needle.length === 0) return false;
  if (/^[a-z0-9 _-]+$/.test(needle)) {
    const escaped = needle.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    return new RegExp(`(?:^|[^a-z0-9])${escaped}(?:$|[^a-z0-9])`).test(haystack);
  }
  return haystack.includes(needle);
}
var EMAIL = /[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/i;
var PHONE = /(?:\+?\d[\d\s().-]{6,18}\d)/;
function fingerprint(value) {
  let hash = 2166136261;
  for (let i = 0; i < value.length; i += 1) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 16777619) >>> 0;
  }
  return hash.toString(16).padStart(8, "0");
}
function detectContact(text) {
  const hits = [];
  const email = EMAIL.exec(text);
  if (email) hits.push({ kind: "email", hash: fingerprint(email[0]) });
  const compact = text.replace(/[\s().-]/g, "");
  const phone = PHONE.exec(compact) ?? PHONE.exec(text);
  if (phone) {
    const digits = phone[0].replace(/\D/g, "");
    if (digits.length >= 7 && digits.length <= 15) {
      hits.push({ kind: "phone", hash: fingerprint(digits) });
    }
  }
  return hits;
}
export {
  containsKeyword,
  detectContact,
  normalize
};
