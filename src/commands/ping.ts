import type { Composer, Context } from "grammy/web";
import { missingConfig } from "../config";
import { keyStatus, openInvite, sealInvite } from "../lib/invite-crypto";
import type { BotDeps } from "../types";

const startedAt = Date.now();

export function registerPing(bot: Composer<Context>, deps: BotDeps): void {
  bot.command("ping", async (ctx) => {
    const began = Date.now();
    const missing = missingConfig(deps.config);
    const lines = [
      "pong",
      `Round trip: ${Date.now() - began} ms`,
      `Process uptime: ${Math.floor((Date.now() - startedAt) / 1000)} s`,
      `Runtime: ${deps.config.runtime}`,
      `Build: ${deps.build.version} (phase ${deps.build.phase})`,
      `Configuration: ${missing.length === 0 ? "complete" : `missing ${missing.join(", ")}`}`,
    ];

    // Owner-only: a live self-test of the invite-encryption path, recorded durably so the result is
    // evidence rather than a claim. Never prints the key or the sealed value.
    if (ctx.from && deps.config.ownerIds.includes(ctx.from.id)) {
      const status = keyStatus();
      let detail = `encryption ${status.available ? `active (key v${status.version})` : `inactive (${status.reason})`}`;
      let outcome = "skipped";
      if (status.available) {
        const sealed = await sealInvite("selftest", { chatId: ctx.chat?.id ?? 0, ref: "selftest" });
        const opened = sealed.ok && sealed.sealed
          ? await openInvite(sealed.sealed, { chatId: ctx.chat?.id ?? 0, ref: "selftest" })
          : { ok: false, plaintext: "", reason: sealed.reason };
        const wrongTenant = sealed.ok && sealed.sealed
          ? await openInvite(sealed.sealed, { chatId: 1, ref: "selftest" })
          : { ok: true, plaintext: "", reason: "" };
        outcome = opened.ok && opened.plaintext === "selftest" && !wrongTenant.ok ? "passed" : "failed";
        detail += ` · round trip ${outcome}`;
      }
      lines.push(`Invite encryption: ${detail}`);
      await deps.systemEvents({
        kind: "system",
        actorId: ctx.from.id,
        chatId: ctx.chat?.id ?? 0,
        action: "invite_crypto_selftest",
        outcome: outcome === "passed" ? "allowed" : "denied",
        detail: detail.slice(0, 200),
      }).catch(() => undefined);
    }

    await ctx.reply(lines.join("\n"));
  });
}
