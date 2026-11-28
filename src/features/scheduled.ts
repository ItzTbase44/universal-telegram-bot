import type { FeatureModule } from "../types";

export const scheduledFeature: FeatureModule = {
  key: "scheduled",
  name: "Scheduled messages",
  phase: 4,
  implemented: false,
  register() {
    // Phase 4: timed sends driven by Base44 workflows.
  },
};
