import type { FeatureModule } from "../types";

export const automationFeature: FeatureModule = {
  key: "automation",
  name: "IF to THEN automation",
  phase: 3,
  implemented: false,
  register() {
    // Phase 3: trigger, condition and action rules over messages and joins.
  },
};
