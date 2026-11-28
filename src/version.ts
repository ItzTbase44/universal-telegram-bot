declare const __SOURCE_HASH__: string;

export interface BuildInfo {
  version: string;
  phase: number;
  sourceHash: string;
}

export const BUILD_INFO: BuildInfo = {
  version: "0.4.0",
  phase: 2,
  sourceHash: __SOURCE_HASH__,
};
