import type { FeatureModule } from "../types";

/**
 * Moderation is command-driven, so this module registers no message hook. It exists so
 * the status screen reports the phase accurately rather than guessing.
 */
export const moderationFeature: FeatureModule = {
  key: "moderation",
  name: "Moderation and enforcement",
  phase: 4,
  implemented: true,
  register: () => {},
};
