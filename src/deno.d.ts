// Minimal Deno surface used by the webhook entry, so tsc can check the source
// without pulling in the full Deno type definitions.
declare const Deno: {
  env: { get(key: string): string | undefined };
  serve(handler: (req: Request) => Response | Promise<Response>): void;
};
