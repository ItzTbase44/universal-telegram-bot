// src/modules/ai/provider.ts
var PROVIDERS = [
  { id: "openai", label: "OpenAI", env: "OPENAI_API_KEY", note: "not requested" },
  { id: "gemini", label: "Google Gemini", env: "GEMINI_API_KEY", note: "not requested" },
  { id: "anthropic", label: "Anthropic Claude", env: "ANTHROPIC_API_KEY", note: "not requested" },
  { id: "grok", label: "xAI Grok", env: "XAI_API_KEY", note: "not requested" },
  { id: "base44", label: "Base44 AI", env: "BASE44_AI_KEY", note: "not requested" }
];
function providerStatus(env) {
  return PROVIDERS.map((provider) => {
    const configured = typeof env[provider.env] === "string" && env[provider.env].trim().length > 0;
    return {
      id: provider.id,
      label: provider.label,
      configured,
      note: configured ? "credential present" : provider.note
    };
  });
}
function anyProviderConfigured(env) {
  return providerStatus(env).some((provider) => provider.configured);
}
var FORBIDDEN_KEYS = [
  "bot_token",
  "TELEGRAM_BOT_TOKEN",
  "webhook_secret",
  "TELEGRAM_WEBHOOK_SECRET",
  "api_key",
  "invite_link"
];
function redactForProvider(payload) {
  const out = {};
  for (const [key, value] of Object.entries(payload)) {
    if (FORBIDDEN_KEYS.some((forbidden) => key.toLowerCase().includes(forbidden.toLowerCase()))) continue;
    out[key] = value;
  }
  return out;
}
function estimateTokens(text) {
  return Math.ceil((text ?? "").length / 4);
}
export {
  anyProviderConfigured,
  estimateTokens,
  providerStatus,
  redactForProvider
};
