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
| Durable deduplication | 10 concurrent requests carrying one `update_id` produced exactly 1 execution and 9 duplicates |
| Replay of a finished update | Returns duplicate and never re-runs |
| Distinct updates unaffected | Separate `update_id` values each processed normally |
| Retention cleanup | A record past `expires_at` was deleted; a future-dated record was kept |
| Audit records | Store only update id, state, random claim token, chat and command. No token or secret |
| Public HTTPS endpoint | `GET` returns health JSON over the public internet |
| grammY in this runtime | grammY 1.48 web build initialises and dispatches under Deno 1.40.2 |
| TypeScript build | `npm run typecheck` passes with `strict` and `noUncheckedIndexedAccess` |

### Storage guarantees, measured

The dedupe store is the `TelegramUpdate` entity. What it does and does not guarantee
was established by probe, not assumption:

- **No uniqueness constraint.** 10 parallel creates with the same `update_id` all persisted.
- **No client-supplied ids.** An id passed on create is ignored, so insert cannot act as a key.
- **Bulk update is atomic.** 10 parallel conditional updates on one record produced exactly
  one `updated: 1` and nine `updated: 0`. This is the claim primitive.
- **Bulk update is rate limited** to 25 calls per 60s per caller. This caps sustained
  throughput at roughly 25 updates a minute; beyond that the function returns 503 and
  Telegram retries. Single update, create and reads showed no limit at 40 to 60 calls,
  so all bookkeeping after the claim avoids the bulk call.
- **Arbitration alone is not safe.** Electing a winner from create plus read, with no
  atomic step, produced 2 executions out of 12 concurrent requests. It was rejected.

Guarantee: at most one execution per update while a claim is live, with explicit recovery
after the 120 second lease expires. Not exactly-once across a crash mid-processing.

### Known limits, measured not assumed

- **Throughput ceiling.** 25 bulk updates per 60s per caller, about 25 updates a minute.
  Exceeding it returns 503 so Telegram retries rather than risking a double send.
- **Crash recovery is at-least-once.** A claim interrupted mid-processing is retried after
  its lease expires, so that update can run twice. This is deliberate.
- **Function console logs are not retrievable** through the platform, so the audit trail
  lives in the entity, not in logs.

### Planned

Group management, channel management, auto forwarding, IF to THEN automation, scheduled
messages, broadcast management, AI assistant, persistent audit storage and health
monitoring are declared as modules in `src/features/` with the phase that delivers each.
They are not implemented yet and no command for them exists.

## Throughput (measured, build 0.1.7)

| Operation | Limit per caller per 60s |
|---|---|
| `entity_list` | 70 |
| `entity_create` | 80 |
| `entity_update_bulk` | 25 |

Uncontended claims now consume **zero** bulk updates. Measured sustained rate is
**35 updates per minute**, set by the read limit at two reads per claim, up from 25 when
bulk updates were the constraint. Past the limit the webhook returns 503 so Telegram
retries. Details and the full concurrency matrix: `docs/FAST-PATH.md`.

## Phase 2A.1 (build 0.2.0)

Group manager foundation, read-only: `/panel`, `/register`, `/unregister`, a bounded
configuration cache and bot permission verification. No message deletion, mute, ban,
kick or automatic moderation exists in this build.

Storage primitive `$inc` was measured before use: atomic, no lost increments at 10 or 50
concurrent writers, but bound to the shared 25-per-60s bulk quota. Clean messages still
cost exactly 2 reads (measured 70/35 = 2.00), so throughput is unchanged at 35/min.
Details: `docs/PHASE-2A.md`.

## Commands and UI (build 0.3.0)

Eleven commands, all with working handlers, in role-scoped Telegram menus. The control
center is `/panel` in private chat: group manager, status, activity logs, security and
help, all backed by real data. No placeholder commands and no dead buttons: an automated
inventory test fails if a menu entry, handler or callback route disagree.

The 21 fake group commands and 9 fake default commands found in the Telegram menu were
cleared from every scope. Full reference: `docs/COMMANDS.md`.

## Build status

Production is **build 0.4.0** (commit `b2a84e8`, source hash `f7a1860c21c1cb7c`),
tagged `v0.4.0` as the rollback point. The `main` branch is being built out toward
1.0.0 and is **not deployed**. Source ahead of production is normal during this build.

## Warning system (build 0.4.0)

Event-sourced: one row per violation, and the count is derived at read time from
distinct `update_id` values. There is no counter, so duplicate rows after a retry cannot
inflate a count, and no bulk quota is spent. `/warn`, `/warnings` and `/unwarn` are
owner or group-admin only and group-scoped. Enforcement does not exist yet; reaching the
limit does nothing. Details and measured limits: `docs/WARNINGS.md`.

## Phase 3 — content filters

Link and domain policies, invite detection, keyword and regex rules, contact and
forward detection, media restrictions. Regex rules are validated against catastrophic
backtracking before they are ever compiled. No message causes an HTTP request. Details:
`docs/PHASE-3-FILTERS.md`.

## Phase 4 — moderation

Delete, mute, unmute, kick, ban, unban, temporary durations, warning thresholds, expiry
recovery, appeals, history and audit. Every destructive action needs both an active mode
and an explicit per-group opt-in, plus fresh Telegram permission checks. Defaults to off.
Nothing has moderated a real member. Details: `docs/PHASE-4-MODERATION.md`.

## Phase 5 — welcome, goodbye and rules

Validated templates with safe escaping and single-pass substitution, username fallback,
an optional Rules button, join-message cleanup and `/setrules`. Off until an administrator
enables them. Details: `docs/PHASE-5-WELCOME.md`.

## Phase 6 — advanced group manager

`/groupinfo`, `/admins`, `/settings`, `/groupstats`, `/setlang`. Telegram is the source of
truth for group data; stored values appear only when a live read fails. Statistics are
bounded reads and are marked unverified when truncated. Details:
`docs/PHASE-6-GROUPMANAGER.md`.

## Phase 7 — advanced channel manager

`/channel`, `/addchannel`, `/channels`, `/channelinfo`, `/channelsettings`,
`/removechannel` (owner only). Channel configuration is isolated from group configuration.
**Blocker: `channel_post` is not in `allowed_updates`, so post monitoring cannot fire in
production.** Details: `docs/PHASE-7-CHANNELS.md`.

## Phase 8 — multi-route auto forward

`/forward`, `/addroute`, `/routes`, `/editroute`, `/delroute`, `/routeinfo` (owner only).
Independent routes with media and keyword filters and three caption modes. Uncertain
deliveries are never retried and never reported as failed. **Channel sources are blocked:
`channel_post` is not delivered.** Details: `docs/PHASE-8-FORWARD.md`.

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
