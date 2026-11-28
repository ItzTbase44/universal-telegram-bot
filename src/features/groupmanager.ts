import type { FeatureModule } from "../types";

/**
 * The group manager is command-driven, so it registers no message hook. It exists so the
 * status screen reports the phase accurately.
 */
export const groupManagerFeature: FeatureModule = {
  key: "groupmanager",
  name: "Advanced group manager",
  phase: 6,
  implemented: true,
  register: () => {},
};
