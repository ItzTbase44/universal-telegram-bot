import type { FeatureModule } from "../types";

export const groupsFeature: FeatureModule = {
  key: "groups",
  name: "Group management",
  phase: 2,
  implemented: false,
  register() {
    // Phase 2: mute, ban, kick, warn, rules and welcome editing.
  },
};
