import type { FeatureModule } from "../types";

export const securityFeature: FeatureModule = {
  key: "security",
  name: "Security and audit",
  phase: 2,
  implemented: false,
  register() {
    // Phase 2: anti-spam, anti-link and the persistent audit log.
  },
};
