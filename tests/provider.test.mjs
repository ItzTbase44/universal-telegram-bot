// AI provider transport: real request shapes, real error classification, no fabricated success.
import {
  completeWithProvider, resolveProvider, scrubSecrets, defaultModel, providerStatus, redactForProvider, estimateTokens,
} from "./.provider.mjs";

let pass = 0, fail = 0;
function check(name, ok, extra) {
  if (ok) { pass += 1; console.log("  PASS " + name); }
  else { fail += 1; console.log("  FAIL " + name, extra ?? ""); }
}

const base = { provider: "openai", apiKey: "sk-test-1234567890abcdef", model: "gpt-4o-mini", messages: [{ role: "user", content: "hi" }] };

function responder(status, body) {
  return async () => ({ ok: status >= 200 && status < 300, status, text: async () => (typeof body === "string" ? body : JSON.stringify(body)) });
}

console.log("provider selection");
check("no key means no provider", resolveProvider({}) === null);
check("blank key is not a provider", resolveProvider({ OPENAI_API_KEY: "   " }) === null);
check("first configured provider wins", resolveProvider({ GEMINI_API_KEY: "g", OPENAI_API_KEY: "o" }).id === "openai");
check("AI_MODEL overrides the default", resolveProvider({ OPENAI_API_KEY: "o", AI_MODEL: "custom" }).model === "custom");
check("default model exists per provider", defaultModel("anthropic").startsWith("claude"));
check("base44 is never auto-selected", resolveProvider({ BASE44_AI_KEY: "x" }) === null);
check("status hides the key value", providerStatus({ OPENAI_API_KEY: "sk-secret" }).every((row) => !JSON.stringify(row).includes("sk-secret")));
check("forbidden keys are stripped", Object.keys(redactForProvider({ text: "a", bot_token: "x", invite_link: "y" })).join(",") === "text");
check("token estimate is deterministic", estimateTokens("12345678") === 2);

console.log("secret scrubbing");
check("openai key is scrubbed", scrubSecrets("error sk-abcdefgh12345678").includes("[redacted]"));
check("bearer token is scrubbed", scrubSecrets("Authorization: Bearer abcdefgh12345678").includes("[redacted]"));
check("bot token is scrubbed", scrubSecrets("8844372626:AAHdqTcvCH1vGWJxfSeofSAs0K5PALDsaw").includes("[redacted]"));
check("plain text survives", scrubSecrets("rate limit exceeded").includes("rate limit"));

console.log("completion outcomes");
const ok = await completeWithProvider({ ...base, fetchImpl: responder(200, { choices: [{ message: { content: "hello there" } }], usage: { prompt_tokens: 5, completion_tokens: 3 }, model: "gpt-4o-mini" }) });
check("success returns text", ok.ok && ok.text === "hello there");
check("success reports usage", ok.promptTokens === 5 && ok.completionTokens === 3);
check("success is not retryable", ok.retryable === false);

const empty = await completeWithProvider({ ...base, fetchImpl: responder(200, { choices: [] }) });
check("empty answer is a failure", !empty.ok && empty.errorKind === "provider_error");

const auth = await completeWithProvider({ ...base, fetchImpl: responder(401, { error: "bad key sk-abcdefgh12345678" }) });
check("401 is auth", auth.errorKind === "auth" && auth.retryable === false);
check("401 body is scrubbed", !auth.error.includes("sk-abcdefgh12345678"));
const limited = await completeWithProvider({ ...base, fetchImpl: responder(429, { error: "slow down" }) });
check("429 is retryable", limited.errorKind === "rate_limit" && limited.retryable === true);
const server = await completeWithProvider({ ...base, fetchImpl: responder(503, "down") });
check("5xx is retryable", server.errorKind === "provider_error" && server.retryable === true);
const bad = await completeWithProvider({ ...base, fetchImpl: responder(400, { error: "bad model" }) });
check("400 is not retryable", bad.errorKind === "bad_request" && bad.retryable === false);
const noKey = await completeWithProvider({ ...base, apiKey: "" });
check("missing key never calls out", noKey.errorKind === "auth" && !noKey.ok);
const unsupported = await completeWithProvider({ ...base, provider: "base44" });
check("undocumented endpoint is unsupported", unsupported.errorKind === "unsupported");

let seenUrl = "", seenBody = null, seenHeaders = null;
const capture = async (url, init) => {
  seenUrl = url; seenBody = JSON.parse(init.body); seenHeaders = init.headers;
  return { ok: true, status: 200, text: async () => JSON.stringify({ choices: [{ message: { content: "ok" } }] }) };
};
await completeWithProvider({ ...base, fetchImpl: capture });
check("openai url", seenUrl.endsWith("/chat/completions") && seenUrl.includes("api.openai.com"));
check("openai sends bearer auth", String(seenHeaders.Authorization).startsWith("Bearer "));
check("openai sends the model", seenBody.model === "gpt-4o-mini");
check("max tokens is bounded", seenBody.max_tokens >= 32 && seenBody.max_tokens <= 2000);

await completeWithProvider({ ...base, provider: "anthropic", model: "claude-3-5-haiku-latest", messages: [{ role: "system", content: "be brief" }, { role: "user", content: "hi" }], fetchImpl: capture });
check("anthropic url", seenUrl.includes("api.anthropic.com/v1/messages"));
check("anthropic uses x-api-key", seenHeaders["x-api-key"] !== undefined && seenHeaders.Authorization === undefined);
check("anthropic moves system out of messages", seenBody.system === "be brief" && seenBody.messages.length === 1);

await completeWithProvider({ ...base, provider: "gemini", model: "gemini-1.5-flash", fetchImpl: capture });
check("gemini url names the model", seenUrl.includes("gemini-1.5-flash:generateContent"));
check("gemini key is in the query", seenUrl.includes("key="));
check("gemini uses contents", Array.isArray(seenBody.contents));

await completeWithProvider({ ...base, provider: "grok", model: "grok-2-latest", fetchImpl: capture });
check("grok uses the x.ai endpoint", seenUrl.includes("api.x.ai"));

const networkDown = await completeWithProvider({ ...base, fetchImpl: async () => { throw new Error("ECONNREFUSED"); } });
check("network error is retryable", networkDown.errorKind === "network" && networkDown.retryable === true);
const timedOut = await completeWithProvider({ ...base, timeoutMs: 1000, fetchImpl: async () => { const error = new Error("The operation was aborted"); throw error; } });
check("abort is a timeout", timedOut.errorKind === "timeout");

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
