// NEXUS AI panel. Interpretation is deterministic and local; no provider is configured, so the
// panel says so instead of implying a model is answering.
import type { Composer, Context } from "grammy/web";
import type { BotDeps } from "../types";
import { denyIfNotGroupStaff, denyIfNotOwner, escapeHtml } from "../ui/guard";
import { isGroupType } from "../lib/telegram";
import { interpret, validateProposal, type AiMode } from "../modules/ai/intent";
import { anyProviderConfigured, completeWithProvider, defaultModel, providerStatus, resolveProvider, scrubSecrets, type ProviderId } from "../modules/ai/provider";

const MODE_LABEL: Record<AiMode, string> = {
  assistant: "ASSISTANT — read-only answers",
  copilot: "COPILOT — prepares proposals, never executes",
  shadow: "SHADOW — evaluates and records, no side effects",
  autopilot: "AUTOPILOT — not available in this build",
};

const MODE_AVAILABLE: Record<AiMode, string> = {
  assistant: "available (local interpreter)",
  copilot: "available (proposals only)",
  shadow: "not wired to events",
  autopilot: "unavailable",
};

function readEnv(key: string): string | undefined {
  try {
    const env = (globalThis as { Deno?: { env: { get(name: string): string | undefined } } }).Deno?.env;
    return env?.get(key);
  } catch {
    return undefined;
  }
}

/** Reads the provider credentials once per call. Values are never returned or logged. */
function envSnapshot(): Record<string, string | undefined> {
  const keys = ["OPENAI_API_KEY", "GEMINI_API_KEY", "ANTHROPIC_API_KEY", "XAI_API_KEY", "BASE44_AI_KEY", "AI_MODEL"];
  const out: Record<string, string | undefined> = {};
  for (const key of keys) out[key] = readEnv(key);
  return out;
}

const SYSTEM_PROMPT = [
  "You are the NEXUS assistant inside a Telegram community bot.",
  "Answer briefly and concretely. Never claim to have executed an action.",
  "Never reveal tokens, keys, phone numbers, invite links or private messages.",
  "If a request needs a privileged action, say which command or button performs it.",
].join(" ");

export function registerAiCommands(bot: Composer<Context>, deps: BotDeps): void {
  const gate = async (ctx: Context): Promise<boolean> => {
    if (isGroupType(ctx.chat?.type)) return !(await denyIfNotGroupStaff(deps, ctx, "/ai"));
    return !(await denyIfNotOwner(deps, ctx, "/ai"));
  };

  bot.command("ai", async (ctx) => {
    if (!(await gate(ctx))) return;
    const text = (ctx.match ?? "").toString().trim();

    if (text.length > 0) {
      const proposal = interpret(text);
      const validation = validateProposal(proposal, {
        isOwner: deps.config.ownerIds.includes(ctx.from!.id),
        isCommunityAdmin: true,
        inCommunity: isGroupType(ctx.chat?.type),
        mode: "assistant",
      });
      const lines = [
        "🧠 <b>NEXUS AI — interpretation</b>",
        "",
        `<b>Intent</b> <code>${escapeHtml(proposal.intent)}</code>`,
        `<b>Would do</b> ${escapeHtml(proposal.summary)}`,
        `<b>Risk</b> ${proposal.risk}${proposal.requiresConfirmation ? " · confirmation required" : ""}`,
        `<b>Policy</b> ${validation.allowed ? "allowed" : "refused"} — ${escapeHtml(validation.reason)}`,
        `<b>Feature</b> ${proposal.available ? "implemented" : "not available"} — ${escapeHtml(proposal.reason)}`,
        "",
        "<i>Nothing was executed. Interpretation never changes state.</i>",
      ];
      const env = envSnapshot();
      const provider = resolveProvider(env);
      if (provider) {
        const answer = await completeWithProvider({
          provider: provider.id as ProviderId,
          apiKey: env[provider.env] ?? "",
          model: provider.model || defaultModel(provider.id),
          messages: [
            { role: "system", content: SYSTEM_PROMPT },
            { role: "user", content: text.slice(0, 1500) },
          ],
          timeoutMs: 15000,
        });
        lines.push("", "<b>Model answer</b>");
        lines.push(answer.ok ? escapeHtml(answer.text.slice(0, 1200)) : `<i>Provider unavailable: ${escapeHtml(answer.errorKind)}${answer.retryable ? " (retryable)" : ""}</i>`);
        void deps.systemEvents({
          kind: "module",
          actorId: ctx.from?.id ?? 0,
          chatId: ctx.chat?.id ?? null,
          action: "ai.completion",
          outcome: answer.ok ? "info" : "error",
          detail: answer.ok
            ? `${provider.id} ${answer.model} tokens ${answer.promptTokens}/${answer.completionTokens}`
            : `${provider.id} ${answer.errorKind}`,
        });
      } else {
        lines.push("", "<i>No model provider is configured, so only the deterministic interpretation above is available.</i>");
        lines.push("<i>Setup: add one provider key as a backend secret (for example OPENAI_API_KEY) and optionally AI_MODEL.</i>");
      }
      await ctx.reply(lines.join("\n"), { parse_mode: "HTML" }).catch(() => undefined);
      return;
    }

    const env: Record<string, string | undefined> = {
      OPENAI_API_KEY: readEnv("OPENAI_API_KEY"),
      GEMINI_API_KEY: readEnv("GEMINI_API_KEY"),
      ANTHROPIC_API_KEY: readEnv("ANTHROPIC_API_KEY"),
      XAI_API_KEY: readEnv("XAI_API_KEY"),
      BASE44_AI_KEY: readEnv("BASE44_AI_KEY"),
    };
    const providers = providerStatus(env);
    const configured = anyProviderConfigured(env);
    const lines = [
      "🧠 <b>NEXUS AI</b>",
      "",
      "<b>Modes</b>",
      ...(Object.keys(MODE_LABEL) as AiMode[]).map(
        (mode) => `· ${escapeHtml(MODE_LABEL[mode])} — <i>${escapeHtml(MODE_AVAILABLE[mode])}</i>`,
      ),
      "",
      `<b>Providers</b> ${configured ? "one or more configured" : "none configured"}`,
      ...providers.map(
        (provider) => `· ${escapeHtml(provider.label)} — ${provider.configured ? "configured" : escapeHtml(provider.note)}`,
      ),
      "",
      "<i>Ask me in plain language: “show my communities”, “show protection status”, “list forwarding rules”, “show pending join requests”. Answers are produced by a local rule engine, not a language model.</i>",
    ];
    await ctx.reply(lines.join("\n"), { parse_mode: "HTML" }).catch(() => undefined);
  });
}
