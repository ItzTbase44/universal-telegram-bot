// Private Base44 Native AI acceptance probe.
//
// Gated by the existing webhook secret so it is never a public unauthenticated AI endpoint.
// It exists to prove InvokeLLM really answers: method availability, authentication, structured
// output, latency and credit state. It returns sanitized diagnostics only.
import { createClientFromRequest } from "npm:@base44/sdk@0.8.63";

const SERVICE = "nexus-ai-probe";

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", "cache-control": "no-store" },
  });
}

function scrub(text: string): string {
  return (text ?? "")
    .replace(/sk-[A-Za-z0-9_-]{8,}/g, "[redacted]")
    .replace(/Bearer\s+[A-Za-z0-9._-]{8,}/gi, "Bearer [redacted]")
    .replace(/\b\d{8,10}:[A-Za-z0-9_-]{30,}\b/g, "[redacted]")
    .slice(0, 500);
}

Deno.serve(async (req) => {
  const expected = Deno.env.get("TELEGRAM_WEBHOOK_SECRET") ?? "";
  const provided = req.headers.get("x-probe-secret") ?? "";
  if (expected === "" || provided !== expected) {
    return json({ ok: false, error: "unauthorized" }, 401);
  }

  const started = Date.now();
  const prompt = "Return a JSON object with status set to \"connected\" and a short original greeting in Bengali.";

  try {
    const base44 = createClientFromRequest(req);
    const client = base44.asServiceRole;
    const hasIntegrations = Boolean(client?.integrations?.Core?.InvokeLLM);
    if (!hasIntegrations) {
      return json({
        ok: false,
        service: SERVICE,
        stage: "sdk_surface",
        error: "asServiceRole.integrations.Core.InvokeLLM is not exposed",
        has_integrations: Boolean(client?.integrations),
        has_core: Boolean(client?.integrations?.Core),
        latency_ms: Date.now() - started,
      });
    }
    const result = await client.integrations.Core.InvokeLLM({
      prompt,
      response_json_schema: {
        type: "object",
        properties: {
          status: { type: "string" },
          greeting_bn: { type: "string" },
        },
        required: ["status", "greeting_bn"],
      },
    });
    const latency = Date.now() - started;
    const parsed = typeof result === "string" ? (() => { try { return JSON.parse(result); } catch { return null; } })() : result;
    return json({
      ok: true,
      service: SERVICE,
      stage: "invoke_llm",
      method: "asServiceRole.integrations.Core.InvokeLLM",
      latency_ms: latency,
      result_type: typeof result,
      result: parsed ?? scrub(String(result)),
      schema_valid: Boolean(parsed && typeof parsed.status === "string" && typeof parsed.greeting_bn === "string"),
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const name = error instanceof Error ? error.name : "Error";
    return json({
      ok: false,
      service: SERVICE,
      stage: "invoke_llm",
      error_name: name,
      error: scrub(message),
      latency_ms: Date.now() - started,
    });
  }
});
