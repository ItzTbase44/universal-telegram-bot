// Content filter evaluation. Pure: no IO, no network, no clock.

import { detectContact, containsKeyword } from "./text";
import { compileRegex, safeTest } from "./safe-regex";
import {
  domainMatches, domainOf, extractUrls, isExternalInvite, isTelegramInvite,
} from "./urls";

export type FilterMode = "off" | "dry" | "active";
export type LinkPolicy = "allow" | "deny" | "allowlist";

export interface FilterPolicy {
  filterMode: FilterMode;
  linkPolicy: LinkPolicy;
  blockInvites: boolean;
  blockContacts: boolean;
  blockForwards: boolean;
  maxLinks: number;
  blockStickers: boolean;
  blockGifs: boolean;
  blockDocuments: boolean;
  blockPhotos: boolean;
  blockVideos: boolean;
}

export interface FilterRule {
  id: string;
  kind: string;
  pattern: string;
  flags: string;
  enabled: boolean;
}

export type MediaKind = "sticker" | "animation" | "document" | "photo" | "video" | "contact" | "none";

export interface ContentSignal {
  text: string;
  hasForward: boolean;
  media: MediaKind;
  hasContactCard: boolean;
}

export interface FilterFinding {
  ruleKind: string;
  ruleId: string | null;
  score: number;
  detail: string;
}

function enabled(rules: FilterRule[], kind: string): FilterRule[] {
  return rules.filter((rule) => rule.enabled && rule.kind === kind);
}

/**
 * Runs every enabled check. Returns an empty array when the message is clean, which is
 * the path that must stay cheap: no database access beyond the cached rule list.
 */
export function evaluateContent(
  signal: ContentSignal,
  policy: FilterPolicy,
  rules: FilterRule[],
): FilterFinding[] {
  if (policy.filterMode === "off") return [];

  const findings: FilterFinding[] = [];
  const text = signal.text ?? "";

  // A keyword allowlist acts as an exemption, not a requirement: a message that hits an
  // allowed keyword is not judged by keyword or regex rules.
  const allowKeywords = enabled(rules, "keyword_allow");
  const exemptByKeyword = allowKeywords.some((rule) => containsKeyword(text, rule.pattern));

  const urls = extractUrls(text);
  const deniedDomains = enabled(rules, "domain_deny");
  const allowedDomains = enabled(rules, "domain_allow");

  for (const url of urls) {
    if (policy.blockInvites && (isTelegramInvite(url) || isExternalInvite(url))) {
      findings.push({ ruleKind: "invite", ruleId: null, score: 2, detail: "invite link" });
      continue;
    }
    const host = domainOf(url);
    if (host === null) {
      if (policy.linkPolicy === "deny") {
        findings.push({ ruleKind: "link", ruleId: null, score: 1, detail: "link" });
      }
      continue;
    }
    const denied = deniedDomains.find((rule) => domainMatches(host, rule.pattern));
    if (denied) {
      findings.push({ ruleKind: "domain_deny", ruleId: denied.id, score: 3, detail: "denied domain" });
      continue;
    }
    if (policy.linkPolicy === "deny") {
      findings.push({ ruleKind: "link", ruleId: null, score: 1, detail: "link" });
      continue;
    }
    if (policy.linkPolicy === "allowlist") {
      const allowed = allowedDomains.some((rule) => domainMatches(host, rule.pattern));
      if (!allowed) {
        findings.push({ ruleKind: "domain_not_allowed", ruleId: null, score: 2, detail: "domain not allowlisted" });
      }
    }
  }

  if (urls.length > policy.maxLinks) {
    findings.push({ ruleKind: "max_links", ruleId: null, score: urls.length - policy.maxLinks, detail: `${urls.length} links` });
  }

  if (!exemptByKeyword) {
    for (const rule of enabled(rules, "keyword_deny")) {
      if (containsKeyword(text, rule.pattern)) {
        findings.push({ ruleKind: "keyword_deny", ruleId: rule.id, score: 2, detail: "blocked keyword" });
        break;
      }
    }
    for (const rule of enabled(rules, "regex")) {
      const compiled = compileRegex(rule.pattern, rule.flags);
      if (compiled && safeTest(compiled, text)) {
        findings.push({ ruleKind: "regex", ruleId: rule.id, score: 2, detail: "regex matched" });
        break;
      }
    }
  }

  if (policy.blockContacts) {
    const contacts = detectContact(text);
    if (signal.hasContactCard || contacts.length > 0) {
      findings.push({ ruleKind: "contact", ruleId: null, score: 2, detail: "contact information" });
    }
  }

  if (policy.blockForwards && signal.hasForward) {
    findings.push({ ruleKind: "forward", ruleId: null, score: 1, detail: "forwarded content" });
  }

  const mediaBlocked =
    (signal.media === "sticker" && policy.blockStickers) ||
    (signal.media === "animation" && policy.blockGifs) ||
    (signal.media === "document" && policy.blockDocuments) ||
    (signal.media === "photo" && policy.blockPhotos) ||
    (signal.media === "video" && policy.blockVideos);
  if (mediaBlocked) {
    findings.push({ ruleKind: "media", ruleId: null, score: 1, detail: signal.media });
  }

  return findings;
}

/** One finding per rule kind, so a message with ten links is one event, not ten. */
export function dedupeFindings(findings: FilterFinding[]): FilterFinding[] {
  const seen = new Map<string, FilterFinding>();
  for (const finding of findings) {
    const existing = seen.get(finding.ruleKind);
    if (!existing || finding.score > existing.score) seen.set(finding.ruleKind, finding);
  }
  return [...seen.values()];
}
