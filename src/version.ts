declare const __SOURCE_HASH__: string;

export interface BuildInfo {
  version: string;
  phase: number;
  sourceHash: string;
}

export const BUILD_INFO: BuildInfo = {
  version: "0.8.3",
  phase: 1,
  sourceHash: __SOURCE_HASH__,
};
