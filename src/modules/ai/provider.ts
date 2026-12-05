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


// ---------------------------------------------------------------------------------------------
// Completion transport
//
// The registry above only reports what exists. This part actually talks to a provider, and it is
// written so that a missing key, a timeout, a rate limit and a bad request are all distinguishable
// outcomes rather than one vague failure. The key is never logged or echoed, and an error body is
// scrubbed before it can reach a log or a chat.
// ---------------------------------------------------------------------------------------------

export interface ChatMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

export interface CompletionRequest {
  provider: ProviderId;
  apiKey: string;
  model: string;
  messages: ChatMessage[];
  maxTokens?: number;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
  baseUrl?: string;
}

export interface CompletionResult {
  ok: boolean;
  text: string;
  model: string;
  promptTokens: number;
  completionTokens: number;
  /** auth | rate_limit | timeout | network | provider_error | bad_request | unsupported */
  errorKind: "none" | "auth" | "rate_limit" | "timeout" | "network" | "provider_error" | "bad_request" | "unsupported";
  error: string;
  retryable: boolean;
  status: number;
}

const DEFAULT_MODEL: Record<ProviderId, string> = {
  openai: "gpt-4o-mini",
  gemini: "gemini-1.5-flash",
  anthropic: "claude-3-5-haiku-latest",
  grok: "grok-2-latest",
  base44: "",
};

export function defaultModel(provider: ProviderId): string {
  return DEFAULT_MODEL[provider];
}

/** First configured provider wins; order is stable so behaviour does not drift between calls. */
export function resolveProvider(env: Record<string, string | undefined>): { id: ProviderId; env: string; model: string } | null {
  for (const provider of PROVIDERS) {
    const value = env[provider.env];
    if (typeof value === "string" && value.trim().length > 0 && provider.id !== "base44") {
      const model = (env.AI_MODEL ?? "").trim() || DEFAULT_MODEL[provider.id];
      return { id: provider.id, env: provider.env, model };
    }
  }
  return null;
}

/** Scrubs anything that looks like a credential out of text that may be shown or logged. */
export function scrubSecrets(text: string): string {
  return (text ?? "")
    .replace(/sk-[A-Za-z0-9_-]{8,}/g, "[redacted]")
    .replace(/AIza[A-Za-z0-9_-]{10,}/g, "[redacted]")
    .replace(/Bearer\s+[A-Za-z0-9._-]{8,}/gi, "Bearer [redacted]")
    .replace(/\b\d{8,10}:[A-Za-z0-9_-]{30,}\b/g, "[redacted]")
    .slice(0, 600);
}

function classify(status: number): { errorKind: CompletionResult["errorKind"]; retryable: boolean } {
  if (status === 401 || status === 403) return { errorKind: "auth", retryable: false };
  if (status === 429) return { errorKind: "rate_limit", retryable: true };
  if (status === 400 || status === 404 || status === 422) return { errorKind: "bad_request", retryable: false };
  if (status >= 500) return { errorKind: "provider_error", retryable: true };
  return { errorKind: "provider_error", retryable: false };
}

function failure(kind: CompletionResult["errorKind"], message: string, retryable: boolean, status = 0, model = ""): CompletionResult {
  return { ok: false, text: "", model, promptTokens: 0, completionTokens: 0, errorKind: kind, error: scrubSecrets(message), retryable, status };
}

/** Single attempt. Callers decide about retries; nothing here retries on its own. */
export async function completeWithProvider(request: CompletionRequest): Promise<CompletionResult> {
  const key = (request.apiKey ?? "").trim();
  if (key === "") return failure("auth", "no credential for this provider", false, 0, request.model);
  if (request.provider === "base44") return failure("unsupported", "no documented Base44 chat endpoint is authorized", false, 0, request.model);
  const doFetch = request.fetchImpl ?? fetch;
  const timeoutMs = Math.min(Math.max(request.timeoutMs ?? 15000, 1000), 30000);
  const maxTokens = Math.min(Math.max(request.maxTokens ?? 600, 32), 2000);
  const baseUrl = (request.baseUrl ?? "").replace(/\/$/, "");

  let url = "";
  let headers: Record<string, string> = { "Content-Type": "application/json" };
  let body: Record<string, unknown> = {};

  if (request.provider === "anthropic") {
    url = `${baseUrl || "https://api.anthropic.com"}/v1/messages`;
    headers = { ...headers, "x-api-key": key, "anthropic-version": "2023-06-01" };
    const system = request.messages.filter((message) => message.role === "system").map((message) => message.content).join("\n");
    body = {
      model: request.model,
      max_tokens: maxTokens,
      system: system || undefined,
      messages: request.messages.filter((message) => message.role !== "system").map((message) => ({ role: message.role, content: message.content })),
    };
  } else if (request.provider === "gemini") {
    url = `${baseUrl || "https://generativelanguage.googleapis.com/v1beta"}/models/${encodeURIComponent(request.model)}:generateContent?key=${encodeURIComponent(key)}`;
    body = {
      contents: request.messages.filter((message) => message.role !== "system").map((message) => ({ role: message.role === "assistant" ? "model" : "user", parts: [{ text: message.content }] })),
      systemInstruction: request.messages.some((message) => message.role === "system")
        ? { parts: [{ text: request.messages.filter((message) => message.role === "system").map((message) => message.content).join("\n") }] }
        : undefined,
      generationConfig: { maxOutputTokens: maxTokens },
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
      signal: controller?.signal,
    });
    const raw = await response.text();
    if (!response.ok) {
      const { errorKind, retryable } = classify(response.status);
      return failure(errorKind, `provider returned ${response.status}: ${raw}`, retryable, response.status, request.model);
    }
    let parsed: Record<string, unknown> = {};
    try {
      parsed = JSON.parse(raw) as Record<string, unknown>;
    } catch {
      return failure("provider_error", "provider returned a non-JSON body", true, response.status, request.model);
    }
    let text = "";
    let promptTokens = 0;
    let completionTokens = 0;
    if (request.provider === "anthropic") {
      const content = (parsed.content as Array<{ text?: string }> | undefined) ?? [];
      text = content.map((part) => part.text ?? "").join("");
      const usage = (parsed.usage as { input_tokens?: number; output_tokens?: number } | undefined) ?? {};
      promptTokens = usage.input_tokens ?? 0;
      completionTokens = usage.output_tokens ?? 0;
    } else if (request.provider === "gemini") {
      const candidates = (parsed.candidates as Array<{ content?: { parts?: Array<{ text?: string }> } }> | undefined) ?? [];
      text = candidates[0]?.content?.parts?.map((part) => part.text ?? "").join("") ?? "";
      const usage = (parsed.usageMetadata as { promptTokenCount?: number; candidatesTokenCount?: number } | undefined) ?? {};
      promptTokens = usage.promptTokenCount ?? 0;
      completionTokens = usage.candidatesTokenCount ?? 0;
    } else {
      const choices = (parsed.choices as Array<{ message?: { content?: string } }> | undefined) ?? [];
      text = choices[0]?.message?.content ?? "";
      const usage = (parsed.usage as { prompt_tokens?: number; completion_tokens?: number } | undefined) ?? {};
      promptTokens = usage.prompt_tokens ?? 0;
      completionTokens = usage.completion_tokens ?? 0;
    }
    if (text.trim() === "") return failure("provider_error", "provider returned an empty answer", true, response.status, request.model);
    return {
      ok: true,
      text: text.slice(0, 4000),
      model: String((parsed.model as string | undefined) ?? request.model),
      promptTokens,
      completionTokens,
      errorKind: "none",
      error: "",
      retryable: false,
      status: response.status,
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const aborted = /abort/i.test(message);
    return failure(aborted ? "timeout" : "network", aborted ? `timed out after ${timeoutMs}ms` : message, true, 0, request.model);
  } finally {
    if (timer) clearTimeout(timer);
  }
}


/**
 * Prepares user text for a model call. Credentials, invite links, phone numbers and bot tokens are
 * removed rather than masked, because a model cannot unlearn what it was shown.
 */
export function sanitizeForModel(text: string): string {
  return (text ?? "")
    .replace(/sk-[A-Za-z0-9_-]{8,}/g, "[key]")
    .replace(/\b\d{8,10}:[A-Za-z0-9_-]{30,}\b/g, "[bot-token]")
    .replace(/https?:\/\/t\.me\/[^\s]+/gi, "[invite]")
    .replace(/\+?\d{9,15}\b/g, "[phone]")
    .replace(/Bearer\s+[A-Za-z0-9._-]{8,}/gi, "Bearer [token]")
    .slice(0, 1500);
}
