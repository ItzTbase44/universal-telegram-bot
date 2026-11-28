import type { FeatureModule } from "../types";

export const forwardingFeature: FeatureModule = {
  key: "forwarding",
  name: "Auto forwarding",
  phase: 3,
  implemented: false,
  register() {
    // Phase 3: source to destination routes, copy or forward mode.
  },
};
