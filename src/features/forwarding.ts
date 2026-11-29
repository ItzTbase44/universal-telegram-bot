import { registerForwarding } from "../modules/forwarding/module";
import type { FeatureModule } from "../types";

export const forwardingFeature: FeatureModule = {
  key: "forwarding",
  name: "Auto forwarding",
  phase: 8,
  implemented: true,
  register: registerForwarding,
};
