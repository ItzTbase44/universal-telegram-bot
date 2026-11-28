import { registerAntiSpam } from "../modules/antispam/module";
import type { FeatureModule } from "../types";

export const antispamFeature: FeatureModule = {
  key: "antispam",
  name: "Anti-spam and anti-flood",
  phase: 2,
  implemented: true,
  register: registerAntiSpam,
};
