# Architecture

## Why a build step exists

Base44 deploys one file per backend function and does not resolve imports between local
files. A readable multi-module TypeScript project therefore cannot be deployed directly.

`build.mjs` closes that gap:

1. esbuild bundles `src/entry/deno.ts` and everything it imports into one ESM file.
2. grammY is marked external so it is not inlined.
3. The bare `grammy` specifier is rewritten to `npm:grammy@1.48.0`, which is how Deno
   resolves npm packages.
4. A guard fails the build if no grammY import was rewritten, so a bundle Deno cannot
   resolve is never emitted.

Result: the repository stays modular and reviewable, and the deployed artifact is a single
file of about 11.6 KB. Only grammY itself is fetched at runtime.

## Request flow

```
Telegram
  |
  | POST + x-telegram-bot-api-secret-token
  v
telegramWebhook (Base44 function)
  |-- GET                  health probe, never reports secret values
  |-- method not POST      405
  |-- secret not set       503, fail closed
  |-- secret mismatch      401
  v
grammY bot.handleUpdate
  |-- auditInbound         records every command before handling
  |-- commands             /start /help /id /ping /status
  |-- ownerOnly            gate on owner-restricted commands
  |-- feature modules      registered only when implemented
  v
Telegram sendMessage
```

## Module contract

Every capability is a `FeatureModule` in `src/features/`:

```ts
{
  key: "groups",
  name: "Group management",
  phase: 2,
  implemented: false,
  register(bot, deps) { /* handlers */ }
}
```

`implemented: false` means the module registers nothing. `/status` and `/help` read the same
registry, so the bot can never advertise a capability that is not wired up.

## Dependency injection

Handlers never read environment variables or global state. They receive `BotDeps`:
configuration, an audit sink, a logger and build info. That keeps the audit sink swappable
(logs today, entity records in the storage phase) and makes handlers testable without a
network.

## Data model plan

Storage arrives with the phase that needs it. Planned entities:

| Entity | Purpose | Phase |
| --- | --- | --- |
| AuditLog | actor, chat, action, outcome, detail, timestamp | 2 |
| ChatRegistry | known groups and channels, titles, admin rights snapshot | 2 |
| Permission | owner and admin allowlists per chat | 2 |
| SecurityRule | anti-spam and anti-link rules per chat | 2 |
| ForwardRoute | source chat to destination chat, mode, filters | 3 |
| AutomationRule | IF conditions and THEN actions | 3 |
| Schedule | message, target chat, timing, recurrence | 4 |
| Broadcast | message, audience segment, delivery counters | 4 |
| HealthCheck | last check, webhook status, pending updates | 5 |

## Security model

- Telegram is the only control surface. There is no web UI to protect.
- The webhook is public by necessity, so it authenticates every request with Telegram's
  secret token header, compared in constant time.
- Owner identity is an explicit numeric allowlist in secrets, never inferred from a first
  message. An empty allowlist denies everyone rather than granting the first caller.
- Nothing secret is committed. The repository holds code and documentation only.

## Phase 6 modules

`lib/i18n.ts` (group language), `lib/groupstats.ts` (bounded counters with exactness
flags), `lib/adminroles.ts` (bot-side roles, owner never grantable), `lib/callbackauth.ts`
(one authorisation decision for button presses), `commands/group.ts` (the five group
manager commands). All five commands reuse `patchConfig` and the shared staff gate.

## Phase 7 modules

`lib/channelref.ts` (reference parsing), `modules/channels/capability.ts` (allowed_updates
analysis and post typing), `lib/channels.ts` (channel configuration), `lib/channel-posts.ts`
(post events with dedupe), `modules/channels/monitor.ts` (channel_post hooks),
`commands/channel.ts`. The channel feature replaced the Phase 1 stub in
`features/channels.ts`; no second channel module was created.

## Phase 8 modules

`modules/forwarding/filters.ts` (pure route matching), `plan.ts` (dedupe identity, failure
classification, retry policy), `lib/forward-routes.ts` (route store),
`lib/forward-events.ts` (delivery log and duplicate gate), `modules/forwarding/module.ts`
(message and channel_post hooks with a 60s route cache), `commands/forward.ts`. The
existing `features/forwarding.ts` stub was implemented in place; no second module.

