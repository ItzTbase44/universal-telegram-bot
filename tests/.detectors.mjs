// src/modules/antispam/detectors.ts
var DEFAULT_SPAM_POLICY = {
  floodWindowSeconds: 10,
  floodMaxMessages: 8,
  duplicateWindowSeconds: 60,
  duplicateMaxRepeats: 3,
  maxMentions: 5,
  maxEmojis: 12,
  maxPunctuationRun: 10,
  maxChars: 4e3,
  newMemberGraceSeconds: 300
};
var MAX_TRACKED_KEYS = 4e3;
var DetectionState = class {
  activity = /* @__PURE__ */ new Map();
  repeats = /* @__PURE__ */ new Map();
  prune() {
    for (const map of [this.activity, this.repeats]) {
      while (map.size > MAX_TRACKED_KEYS) {
        const oldest = map.keys().next().value;
        if (oldest === void 0) break;
        map.delete(oldest);
      }
    }
  }
  observe(key, at, hash, policy) {
    const floodFrom = at - policy.floodWindowSeconds * 1e3;
    const dupFrom = at - policy.duplicateWindowSeconds * 1e3;
    const times = (this.activity.get(key) ?? []).filter((t) => t > floodFrom);
    times.push(at);
    this.activity.set(key, times);
    const hashes = (this.repeats.get(key) ?? []).filter((entry) => entry.at > dupFrom);
    hashes.push({ hash, at });
    this.repeats.set(key, hashes);
    this.prune();
    return {
      flood: times.length,
      duplicate: hashes.filter((entry) => entry.hash === hash).length
    };
  }
  reset(key) {
    if (key === void 0) {
      this.activity.clear();
      this.repeats.clear();
      return;
    }
    this.activity.delete(key);
    this.repeats.delete(key);
  }
  size() {
    return this.activity.size;
  }
};
function textHash(text) {
  let hash = 2166136261;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 16777619) >>> 0;
  }
  return hash >>> 0;
}
function countEmojis(text) {
  let count = 0;
  for (const _ of text.match(/\p{Extended_Pictographic}/gu) ?? []) count += 1;
  return count;
}
function maxPunctuationRun(text) {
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
function countMentions(text) {
  return (text.match(/@[A-Za-z0-9_]{3,}/g) ?? []).length;
}
function keyFor(chatId, userId) {
  return `${chatId}:${userId}`;
}
function evaluate(signal, policy, state) {
  const findings = [];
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
      detail: `${windowed.flood} messages in ${policy.floodWindowSeconds}s`
    });
  }
  if (windowed.duplicate > policy.duplicateMaxRepeats) {
    findings.push({
      rule: "duplicate",
      score: windowed.duplicate - policy.duplicateMaxRepeats,
      detail: `${windowed.duplicate} repeats`
    });
  }
  if (signal.joinedAt !== null && signal.at - signal.joinedAt < policy.newMemberGraceSeconds * 1e3) {
    const burst = findings.filter((f) => f.rule === "flood" || f.rule === "duplicate" || f.rule === "mentions");
    if (burst.length > 0) {
      findings.push({ rule: "new_member", score: burst.length, detail: "inside grace window" });
    }
  }
  return findings;
}
function strongest(findings) {
  let best = null;
  for (const finding of findings) {
    if (best === null || finding.score > best.score) best = finding;
  }
  return best;
}
export {
  DEFAULT_SPAM_POLICY,
  DetectionState,
  countEmojis,
  countMentions,
  evaluate,
  keyFor,
  maxPunctuationRun,
  strongest,
  textHash
};
