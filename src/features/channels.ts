import type { FeatureModule } from "../types";

export const channelsFeature: FeatureModule = {
  key: "channels",
  name: "Channel management",
  phase: 2,
  implemented: false,
  register() {
    // Phase 2: post, pin, edit and delete in channels where the bot is admin.
  },
};
