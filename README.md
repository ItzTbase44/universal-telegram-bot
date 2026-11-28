# universal-telegram-bot

IT'z Universal Telegram Super Bot. A Telegram-first operations bot built with grammY and
TypeScript, running on a Base44 backend. Every owner control happens inside Telegram.
There is no website, dashboard, or mobile app.

Source of truth for the running code: this repository. Runtime: Base44 backend functions.

## Status

Phase 1 of 6 is complete. This README lists only what exists and has been tested. Anything
not listed under Verified or Implemented is planned, not delivered.

### Verified

| Capability | Evidence |
| --- | --- |
| Public HTTPS webhook endpoint | `GET /functions/telegramWebhook` returns HTTP 200 health JSON over the public internet |
| Fail-closed update handling | A POST without the secret header is refused with HTTP 503 while no secret is configured, never processed |
| Method discipline | Unsupported HTTP methods return 405 |
| grammY runs in the Base44 runtime | grammY 1.48.0 loads, constructs a Bot, and dispatches a synthetic update under Deno 1.40.2 |
| TypeScript build is clean | `npm run typecheck` passes with `strict` and `noUncheckedIndexedAccess` |
| Reproducible deploy artifact | `npm run build` emits a single 11.6 KB file with one external `npm:grammy@1.48.0` import |

### Implemented, awaiting a live bot token

These are written and bundled, but have not yet exchanged a message with real Telegram
because no bot token is configured.

- `/start` introduces the bot and reveals the caller's Telegram user ID.
- `/help` lists commands, filtered by whether the caller is the owner.
- `/id` reports user, chat and topic IDs.
- `/ping` reports round-trip time, process uptime, runtime and configuration completeness.
- `/status` (owner only) lists every feature module with its phase.
- Owner gate: owner-only commands are refused for everyone else, and every refusal is audited.
- Inbound command audit: every command received is recorded before a handler runs.
- Webhook secret verification using a constant-time comparison.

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
