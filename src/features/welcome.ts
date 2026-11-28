import { registerWelcome } from "../modules/welcome/module";
import type { FeatureModule } from "../types";

export const welcomeFeature: FeatureModule = {
  key: "welcome",
  name: "Welcome, goodbye and rules",
  phase: 5,
  implemented: true,
  register: registerWelcome,
};
