import type { GroupConfig } from "../../lib/groups";
import type { SpamPolicy } from "./detectors";

/** Group configuration to detector thresholds. Every value is bounded by the store. */
export function policyFromGroup(group: GroupConfig): SpamPolicy {
  return {
    floodWindowSeconds: group.floodWindowSeconds,
    floodMaxMessages: group.floodMaxMessages,
    duplicateWindowSeconds: group.duplicateWindowSeconds,
    duplicateMaxRepeats: group.duplicateMaxRepeats,
    maxMentions: group.maxMentions,
    maxEmojis: group.maxEmojis,
    maxPunctuationRun: group.maxPunctuationRun,
    maxChars: group.maxChars,
    newMemberGraceSeconds: group.newMemberGraceSeconds,
  };
}
