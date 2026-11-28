declare const __SOURCE_HASH__: string;

export interface BuildInfo {
  version: string;
  phase: number;
  sourceHash: string;
}

export const BUILD_INFO: BuildInfo = {
  version: "0.1.6",
  phase: 1,
  sourceHash: typeof __SOURCE_HASH__ === "string" ? __SOURCE_HASH__ : "unknown",
};
