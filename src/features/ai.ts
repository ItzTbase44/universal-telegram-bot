import type { FeatureModule } from "../types";

export const aiFeature: FeatureModule = {
  key: "ai",
  name: "AI assistant",
  phase: 5,
  implemented: false,
  register() {
    // Phase 5: routes only the messages that need reasoning to the Superagent.
  },
};
