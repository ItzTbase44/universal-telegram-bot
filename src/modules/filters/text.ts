// Keyword and contact-information matching.

/** Lowercased, zero-width characters removed, whitespace collapsed. */
export function normalize(text: string): string {
  return text
    .toLowerCase()
    .replace(/[\u200B-\u200D\uFEFF]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Keyword match. Latin keywords are matched on word boundaries so "ass" does not fire
 * inside "class"; other scripts fall back to a plain substring test.
 */
export function containsKeyword(text: string, keyword: string): boolean {
  const haystack = normalize(text);
  const needle = normalize(keyword);
  if (needle.length === 0) return false;
  if (/^[a-z0-9 _-]+$/.test(needle)) {
    const escaped = needle.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    return new RegExp(`(?:^|[^a-z0-9])${escaped}(?:$|[^a-z0-9])`).test(haystack);
  }
  return haystack.includes(needle);
}

const EMAIL = /[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/i;
/** Digits with common separators, 7 to 15 digits total. */
const PHONE = /(?:\+?\d[\d\s().-]{6,18}\d)/;

export interface ContactHit {
  kind: "email" | "phone";
  /** Fingerprint only; the matched value is never stored. */
  hash: string;
}

function fingerprint(value: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < value.length; i += 1) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, "0");
}

/**
 * Finds contact information in plain text. Separators are stripped before the phone
 * test so "9 8 7 6 5 4 3 2" is still recognised.
 */
export function detectContact(text: string): ContactHit[] {
  const hits: ContactHit[] = [];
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
