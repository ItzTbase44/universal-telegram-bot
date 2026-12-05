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
var DEFAULT_MODEL = {
  openai: "gpt-4o-mini",
  gemini: "gemini-1.5-flash",
  anthropic: "claude-3-5-haiku-latest",
  grok: "grok-2-latest",
  base44: ""
};
function defaultModel(provider) {
  return DEFAULT_MODEL[provider];
}
function resolveProvider(env) {
  for (const provider of PROVIDERS) {
    const value = env[provider.env];
    if (typeof value === "string" && value.trim().length > 0 && provider.id !== "base44") {
      const model = (env.AI_MODEL ?? "").trim() || DEFAULT_MODEL[provider.id];
      return { id: provider.id, env: provider.env, model };
    }
  }
  return null;
}
function scrubSecrets(text) {
  return (text ?? "").replace(/sk-[A-Za-z0-9_-]{8,}/g, "[redacted]").replace(/AIza[A-Za-z0-9_-]{10,}/g, "[redacted]").replace(/Bearer\s+[A-Za-z0-9._-]{8,}/gi, "Bearer [redacted]").replace(/\b\d{8,10}:[A-Za-z0-9_-]{30,}\b/g, "[redacted]").slice(0, 600);
}
function classify(status) {
  if (status === 401 || status === 403) return { errorKind: "auth", retryable: false };
  if (status === 429) return { errorKind: "rate_limit", retryable: true };
  if (status === 400 || status === 404 || status === 422) return { errorKind: "bad_request", retryable: false };
  if (status >= 500) return { errorKind: "provider_error", retryable: true };
  return { errorKind: "provider_error", retryable: false };
}
function failure(kind, message, retryable, status = 0, model = "") {
  return { ok: false, text: "", model, promptTokens: 0, completionTokens: 0, errorKind: kind, error: scrubSecrets(message), retryable, status };
}
async function completeWithProvider(request) {
  const key = (request.apiKey ?? "").trim();
  if (key === "") return failure("auth", "no credential for this provider", false, 0, request.model);
  if (request.provider === "base44") return failure("unsupported", "no documented Base44 chat endpoint is authorized", false, 0, request.model);
  const doFetch = request.fetchImpl ?? fetch;
  const timeoutMs = Math.min(Math.max(request.timeoutMs ?? 15e3, 1e3), 3e4);
  const maxTokens = Math.min(Math.max(request.maxTokens ?? 600, 32), 2e3);
  const baseUrl = (request.baseUrl ?? "").replace(/\/$/, "");
  let url = "";
  let headers = { "Content-Type": "application/json" };
  let body = {};
  if (request.provider === "anthropic") {
    url = `${baseUrl || "https://api.anthropic.com"}/v1/messages`;
    headers = { ...headers, "x-api-key": key, "anthropic-version": "2023-06-01" };
    const system = request.messages.filter((message) => message.role === "system").map((message) => message.content).join("\n");
    body = {
      model: request.model,
      max_tokens: maxTokens,
      system: system || void 0,
      messages: request.messages.filter((message) => message.role !== "system").map((message) => ({ role: message.role, content: message.content }))
    };
  } else if (request.provider === "gemini") {
    url = `${baseUrl || "https://generativelanguage.googleapis.com/v1beta"}/models/${encodeURIComponent(request.model)}:generateContent?key=${encodeURIComponent(key)}`;
    body = {
      contents: request.messages.filter((message) => message.role !== "system").map((message) => ({ role: message.role === "assistant" ? "model" : "user", parts: [{ text: message.content }] })),
      systemInstruction: request.messages.some((message) => message.role === "system") ? { parts: [{ text: request.messages.filter((message) => message.role === "system").map((message) => message.content).join("\n") }] } : void 0,
      generationConfig: { maxOutputTokens: maxTokens }
    };
  } else {
    url = `${baseUrl || (request.provider === "grok" ? "https://api.x.ai/v1" : "https://api.openai.com/v1")}/chat/completions`;
    headers = { ...headers, Authorization: `Bearer ${key}` };
    body = { model: request.model, messages: request.messages, max_tokens: maxTokens };
  }
  const controller = typeof AbortController === "function" ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
  try {
    const response = await doFetch(url, {
      method: "POST",
      headers,
      body: JSON.stringify(body),
      signal: controller?.signal
    });
    const raw = await response.text();
    if (!response.ok) {
      const { errorKind, retryable } = classify(response.status);
      return failure(errorKind, `provider returned ${response.status}: ${raw}`, retryable, response.status, request.model);
    }
    let parsed = {};
    try {
      parsed = JSON.parse(raw);
    } catch {
      return failure("provider_error", "provider returned a non-JSON body", true, response.status, request.model);
    }
    let text = "";
    let promptTokens = 0;
    let completionTokens = 0;
    if (request.provider === "anthropic") {
      const content = parsed.content ?? [];
      text = content.map((part) => part.text ?? "").join("");
      const usage = parsed.usage ?? {};
      promptTokens = usage.input_tokens ?? 0;
      completionTokens = usage.output_tokens ?? 0;
    } else if (request.provider === "gemini") {
      const candidates = parsed.candidates ?? [];
      text = candidates[0]?.content?.parts?.map((part) => part.text ?? "").join("") ?? "";
      const usage = parsed.usageMetadata ?? {};
      promptTokens = usage.promptTokenCount ?? 0;
      completionTokens = usage.candidatesTokenCount ?? 0;
    } else {
      const choices = parsed.choices ?? [];
      text = choices[0]?.message?.content ?? "";
      const usage = parsed.usage ?? {};
      promptTokens = usage.prompt_tokens ?? 0;
      completionTokens = usage.completion_tokens ?? 0;
    }
    if (text.trim() === "") return failure("provider_error", "provider returned an empty answer", true, response.status, request.model);
    return {
      ok: true,
      text: text.slice(0, 4e3),
      model: String(parsed.model ?? request.model),
      promptTokens,
      completionTokens,
      errorKind: "none",
      error: "",
      retryable: false,
      status: response.status
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const aborted = /abort/i.test(message);
    return failure(aborted ? "timeout" : "network", aborted ? `timed out after ${timeoutMs}ms` : message, true, 0, request.model);
  } finally {
    if (timer) clearTimeout(timer);
  }
}
function sanitizeForModel(text) {
  return (text ?? "").replace(/sk-[A-Za-z0-9_-]{8,}/g, "[key]").replace(/\b\d{8,10}:[A-Za-z0-9_-]{30,}\b/g, "[bot-token]").replace(/https?:\/\/t\.me\/[^\s]+/gi, "[invite]").replace(/\+?\d{9,15}\b/g, "[phone]").replace(/Bearer\s+[A-Za-z0-9._-]{8,}/gi, "Bearer [token]").slice(0, 1500);
}
export {
  anyProviderConfigured,
  completeWithProvider,
  defaultModel,
  estimateTokens,
  providerStatus,
  redactForProvider,
  resolveProvider,
  sanitizeForModel,
  scrubSecrets
};
