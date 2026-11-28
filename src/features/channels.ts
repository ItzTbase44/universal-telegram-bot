import { registerChannelMonitor } from "../modules/channels/monitor";
import type { FeatureModule } from "../types";

export const channelsFeature: FeatureModule = {
  key: "channels",
  name: "Channel management",
  phase: 7,
  implemented: true,
  register: registerChannelMonitor,
};
