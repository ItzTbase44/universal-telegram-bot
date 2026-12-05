// NEXUS AI provider registry.
//
// A provider is usable only when its credential is actually present in the environment. Nothing
// here invents connectivity: with no key configured the engine reports "no provider" and the
// deterministic interpreter keeps working on its own.

export type ProviderId = "openai" | "gemini" | "anthropic" | "grok" | "base44";

export interface ProviderStatus {
  id: ProviderId;
  label: string;
  configured: boolean;
  note: string;
}

const PROVIDERS: Array<{ id: ProviderId; label: string; env: string; note: string }> = [
  { id: "openai", label: "OpenAI", env: "OPENAI_API_KEY", note: "not requested" },
  { id: "gemini", label: "Google Gemini", env: "GEMINI_API_KEY", note: "not requested" },
  { id: "anthropic", label: "Anthropic Claude", env: "ANTHROPIC_API_KEY", note: "not requested" },
  { id: "grok", label: "xAI Grok", env: "XAI_API_KEY", note: "not requested" },
  { id: "base44", label: "Base44 AI", env: "BASE44_AI_KEY", note: "not requested" },
];

/** Reports what exists, without ever exposing a key. */
export function providerStatus(env: Record<string, string | undefined>): ProviderStatus[] {
  return PROVIDERS.map((provider) => {
    const configured = typeof env[provider.env] === "string" && env[provider.env]!.trim().length > 0;
    return {
      id: provider.id,
      label: provider.label,
      configured,
      note: configured ? "credential present" : provider.note,
    };
  });
}

export function anyProviderConfigured(env: Record<string, string | undefined>): boolean {
  return providerStatus(env).some((provider) => provider.configured);
}

/** A request to a provider must never carry these, whatever the caller asked for. */
const FORBIDDEN_KEYS = [
  "bot_token",
  "TELEGRAM_BOT_TOKEN",
  "webhook_secret",
  "TELEGRAM_WEBHOOK_SECRET",
  "api_key",
  "invite_link",
];

export function redactForProvider(payload: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(payload)) {
    if (FORBIDDEN_KEYS.some((forbidden) => key.toLowerCase().includes(forbidden.toLowerCase()))) continue;
    out[key] = value;
  }
  return out;
}

/** Deterministic cost estimate, so usage reporting needs no provider call. */
export function estimateTokens(text: string): number {
  return Math.ceil((text ?? "").length / 4);
}
