import type { FeatureModule } from "../types";

export const healthFeature: FeatureModule = {
  key: "health",
  name: "Health monitoring",
  phase: 5,
  implemented: false,
  register() {
    // Phase 5: getMe and getWebhookInfo checks with owner alerts.
  },
};
