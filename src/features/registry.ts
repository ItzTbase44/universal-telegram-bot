import type { FeatureModule } from "../types";
import { aiFeature } from "./ai";
import { antispamFeature } from "./antispam";
import { automationFeature } from "./automation";
import { broadcastFeature } from "./broadcast";
import { channelsFeature } from "./channels";
import { forwardingFeature } from "./forwarding";
import { filtersFeature } from "./filters";
import { groupsFeature } from "./groups";
import { moderationFeature } from "./moderation";
import { welcomeFeature } from "./welcome";
import { groupManagerFeature } from "./groupmanager";
import { healthFeature } from "./health";
import { scheduledFeature } from "./scheduled";
import { securityFeature } from "./security";

/** Every capability the project promises, with the phase that delivers it. */
export const FEATURES: FeatureModule[] = [
  groupsFeature,
  antispamFeature,
  filtersFeature,
  moderationFeature,
  welcomeFeature,
  groupManagerFeature,
  channelsFeature,
  forwardingFeature,
  automationFeature,
  scheduledFeature,
  broadcastFeature,
  aiFeature,
  securityFeature,
  healthFeature,
];

export { FEATURE_STATUS, STATUS_ORDER, statusFor, countByStatus } from "./status";
export type { FeatureStatus, FeatureStatusEntry } from "./status";
