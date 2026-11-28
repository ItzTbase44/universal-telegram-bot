import { registerContentFilter } from "../modules/filters/module";
import type { FeatureModule } from "../types";

export const filtersFeature: FeatureModule = {
  key: "filters",
  name: "Anti-link and content filter",
  phase: 3,
  implemented: true,
  register: registerContentFilter,
};
