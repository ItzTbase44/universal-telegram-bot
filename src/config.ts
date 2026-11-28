export interface AppConfig {
  botToken: string | null;
  webhookSecret: string | null;
  ownerIds: number[];
  runtime: "base44" | "local";
}

export type EnvReader = (key: string) => string | undefined;

const readProcessEnv: EnvReader = (key) => {
  try {
    return Deno.env.get(key) ?? undefined;
  } catch {
    return undefined;
  }
};

export function parseOwnerIds(raw: string | undefined): number[] {
  if (!raw) return [];
  const ids: number[] = [];
  for (const part of raw.split(/[,\s]+/)) {
    const value = Number.parseInt(part.trim(), 10);
    if (Number.isSafeInteger(value) && value > 0 && !ids.includes(value)) ids.push(value);
  }
  return ids;
}

export function loadConfig(env: EnvReader = readProcessEnv): AppConfig {
  const botToken = env("TELEGRAM_BOT_TOKEN")?.trim() || null;
  const webhookSecret = env("TELEGRAM_WEBHOOK_SECRET")?.trim() || null;
  return {
    botToken,
    webhookSecret,
    ownerIds: parseOwnerIds(env("TELEGRAM_OWNER_IDS")),
    runtime: env("BASE44_APP_ID") ? "base44" : "local",
  };
}

/** Names of the settings that still have to be provided before the bot can run. */
export function missingConfig(config: AppConfig): string[] {
  const missing: string[] = [];
  if (!config.botToken) missing.push("TELEGRAM_BOT_TOKEN");
  if (!config.webhookSecret) missing.push("TELEGRAM_WEBHOOK_SECRET");
  if (config.ownerIds.length === 0) missing.push("TELEGRAM_OWNER_IDS");
  return missing;
}
