# universal-telegram-bot

IT'z Universal Telegram Super Bot. A Telegram-first operations bot built with grammY and
TypeScript, running on a Base44 backend. Every owner control happens inside Telegram.
There is no website, dashboard, or mobile app.

Source of truth for the running code: this repository. Runtime: Base44 backend functions.

## Status

Phase 1 is complete and verified against live Telegram. This README lists only what exists
and has been tested.

### Verified live

| Capability | Evidence |
| --- | --- |
| Secrets reach the function | Health probe reports which settings are missing, never their values |
| Bot identity | `getMe` returns @ItzGCMbot, id 8844372626, privacy mode off |
| Webhook registered | `setWebhook` returned true, `getWebhookInfo` shows the deployed URL, 0 pending, no last error |
| Webhook authentication | A missing or wrong secret header returns 401 and the update is never processed |
| Commands execute | /start, /help, /id, /ping and /status all returned ok and were delivered |
| Bot can deliver | `sendMessage` to both owner chats returned message ids 35 and 36 |
| No retry storm | A malformed update is acknowledged, not answered with a 5xx |
| Duplicate suppression | A repeated `update_id` is acknowledged as duplicate within a warm instance |
| Public HTTPS endpoint | `GET` returns health JSON over the public internet |
| grammY in this runtime | grammY 1.48 web build initialises and dispatches under Deno 1.40.2 |
| TypeScript build | `npm run typecheck` passes with `strict` and `noUncheckedIndexedAccess` |

### Known limits, measured not assumed

- **Duplicate suppression is per instance.** A third delivery of the same `update_id`, routed
  to a different instance, was processed again. Durable suppression needs the entity store.
- **Owner recognition needs `TELEGRAM_OWNER_IDS`.** While it is unset, every owner command is
  denied and /start reports guest access.
- **Function console logs are not retrievable** through the platform, so audit entries
  currently exist only inside the request path.

### Planned

Group management, channel management, auto forwarding, IF to THEN automation, scheduled
messages, broadcast management, AI assistant, persistent audit storage and health
monitoring are declared as modules in `src/features/` with the phase that delivers each.
They are not implemented yet and no command for them exists.

## Architecture

```
Telegram  ->  Base44 function (public HTTPS)  ->  grammY dispatcher  ->  commands
                        |                                                  |
                        |-- secret header check                            |-- owner gate
                        |-- audit sink                                     |-- feature modules
```

- **Base44** hosts the backend function, the scheduler and the database. Nothing runs on a
  separate server.
- **grammY + TypeScript** is the bot framework. Source lives in `src/` as small modules.
- **Build step**: Base44 functions are single-file and cannot import local modules, so
  `npm run build` bundles `src/` into `dist/telegramWebhook.js` and rewrites the grammY
  import to Deno's `npm:` scheme. The repo stays modular, the deployed file stays one file.

See `docs/ARCHITECTURE.md`, `docs/CAPABILITY-AUDIT.md` and `docs/DEPLOYMENT.md`.

## Layout

```
src/
  entry/deno.ts        Base44 function entry: routing, secret check, health probe
  bot.ts               Bot factory, middleware order, feature registration
  config.ts            Environment and secret loading, missing-config reporting
  version.ts           Build identity
  commands/            /start /help /id /ping /status and the command catalog
  middleware/          owner gate, inbound audit
  features/            one module per capability, each tagged with its phase
  lib/                 logger, Telegram helpers, constant-time compare
docs/                  architecture, capability audit, deployment runbook
base44/entities/       entity design for the storage phase
```

## Local use

```bash
npm install
npm run typecheck
npm run build
```

## Security

- No token, secret or credential is stored in this repository. Configuration is read from
  environment variables, which Base44 supplies from its encrypted secret store.
- `.env` and `dist/` are ignored by git.
- The webhook refuses to process updates unless the Telegram secret header matches.
- With no owner configured, every owner command is denied. An unconfigured deployment
  cannot be claimed by a stranger.

## License

MIT. See [LICENSE](LICENSE).
