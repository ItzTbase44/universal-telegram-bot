// NEXUS AI panel. Interpretation is deterministic and local; no provider is configured, so the
// panel says so instead of implying a model is answering.
import type { Composer, Context } from "grammy/web";
import type { BotDeps } from "../types";
import { denyIfNotGroupStaff, denyIfNotOwner, escapeHtml } from "../ui/guard";
import { isGroupType } from "../lib/telegram";
import { interpret, validateProposal, type AiMode } from "../modules/ai/intent";
import { anyProviderConfigured, providerStatus } from "../modules/ai/provider";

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
