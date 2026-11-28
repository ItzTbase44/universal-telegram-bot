// Minimal Deno surface used by the webhook entry, so tsc can check the source
// without pulling in the full Deno type definitions.
declare const Deno: {
  env: { get(key: string): string | undefined };
  serve(handler: (req: Request) => Response | Promise<Response>): void;
};

// The Base44 SDK is provided by the platform runtime, not bundled.
declare module "@base44/sdk" {
  export function createClientFromRequest(req: Request): {
    entities: Record<string, unknown>;
    asServiceRole: { entities: Record<string, unknown> };
  };
}
