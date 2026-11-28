import type { FeatureModule } from "../types";

export const broadcastFeature: FeatureModule = {
  key: "broadcast",
  name: "Broadcast management",
  phase: 4,
  implemented: false,
  register() {
    // Phase 4: audience segments, delivery reports and rate limiting.
  },
};
