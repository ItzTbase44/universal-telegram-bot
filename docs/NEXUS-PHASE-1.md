# NEXUS INFINITY — Phase 0 audit and Phase 1 foundation

Date: 2026-12-03. Build 0.5.0, phase 1.

## Phase 0 — what was actually verified

| Check | Result | How it was verified |
| --- | --- | --- |
| Backend function deployed | Yes, `telegramWebhook`, build 0.4.0, source hash `f7a1860c21c1cb7c` | `GET /functions/telegramWebhook` returned `ok:true`, `missing:[]` |
| Secrets present | `TELEGRAM_BOT_TOKEN`, `TELEGRAM_WEBHOOK_SECRET`, `TELEGRAM_OWNER_IDS` all set; 2 owners parsed | Function health payload |
| Bot identity via Telegram | **FAILED — 401 Unauthorized** | `getMe` with the stored token returned `{"ok":false,"error_code":401,"description":"Unauthorized"}` |
| Token shape | Bot id `8844372626` (`@ItzGCMbot`), 35-character secret, valid charset | Local validation of the stored value, no value printed |
| Webhook state | **Could not be read** — `getWebhookInfo` needs the same rejected token | `getWebhookInfo` returned 401 |
| Updates delivered | None since 2026-11-28 23:00 | Function runtime log |
| Entities | 19 Telegram entities live, plus `TelegramUser` and `TelegramSystemEvent` created in this phase | Entity schema API |
| Registered groups/channels/routes | 0 records returned by bounded reads | Entity reads |
| Base44 REST API with the sandbox service token | **Rejected** — `App not found` / `401 Unauthorized` | Direct calls to `https://base44.app/api/apps/<id>` |
| Platform capability set | Backend functions, entities, workflows, secrets, scheduled workflows all available | Platform skills and prior phases |

### The blocker

The configured bot token is rejected by Telegram with `401 Unauthorized`. The value is
well formed for `@ItzGCMbot`, so the token itself is no longer valid: it was either
regenerated in BotFather, or the bot was deleted and recreated.

Consequences until a valid token is supplied:

- The bot cannot send or receive anything. `getMe`, `getWebhookInfo`, `setWebhook` and
  every Bot API call fail.
- Revoking a token makes Telegram drop the webhook, so the webhook has to be registered
  again after the new token is in place.
- No live acceptance test of any phase is possible, including this one.

Nothing else in the project is blocked. Code, entities and tests do not depend on the
token.

## Phase 1 — what was implemented

### Commands

| Command | Scope | Behaviour |
| --- | --- | --- |
| `/start` | public | Registers the account and opens the NEXUS menu in private; brief identity reply in a group |
| `/menu` | public | Opens the NEXUS main menu; in a group it points at the private chat |
| `/cancel` | public | Clears the stored conversation state and says whether anything was pending |
| `/admin` | owner | Opens the Global Owner Console with real counts; refused server-side for everyone else |
| `/health` | owner | Build, source hash, owners, missing configuration, instance uptime, and a real `getMe` result |
| `/help` | public | Command list filtered by owner/admin/member |

### Interface

The main menu is the NEXUS layout with the twelve module entries, the owner console shown
only to allowlisted owners, and a close button. Navigation edits one message instead of
posting a new one, and every callback is answered.

Honesty rules enforced in `src/ui/nexus.ts` and covered by tests:

- A screen may only print numbers read from storage in that request.
- Modules that are not built say so and name their phase. Automation, Auto Approval,
  Content Studio, File Vault, Smart Tools, Premium and Support are explicitly labelled.
- Counters are labelled as bounded reads, i.e. lower bounds.
- Intelligence states that its numbers are observations, not community totals.
- Premium states that no plan can be purchased and no price is set.

### Data

New entities, both additive and backward compatible:

- `TelegramUser` — account registry, language, AI mode, plan, role, status, pending
  conversation state with an expiry, consent timestamp.
- `TelegramSystemEvent` — audit trail for privileged and lifecycle actions.

Role handling: the stored role is reconciled against the server-side owner allowlist on
every contact. A stored `GLOBAL_OWNER` without the allowlist is demoted to
`REGISTERED_USER`; a restricted account promoted by the allowlist becomes
`GLOBAL_OWNER`. Callback data never carries authorization.

Write economy: a refresh only writes when a value actually changed, and `last_seen_at`
is written at most every ten minutes, so tapping the menu does not cost a write per tap.

## Test evidence

`node tests/run-all.mjs` → **488 tests passed across 11 suites, 0 failed.**
`tests/nexus.test.mjs` adds 119 checks: parsing, role reconciliation, repository
create/update/no-write/state behaviour against a fake entity client, failure paths,
every module screen, owner gating, callback size limit, localization, health reporting,
and command registry consistency. `tests/inventory.mjs` confirms no dead buttons, no
orphan handlers and that every owner command is gated server-side.

`npx tsc --noEmit` is clean. `MINIFY=1 node build.mjs` produces
`dist/telegramWebhook.js` at 156,405 bytes, source hash `9765c0b52f88af69`.

## What is not done, and why

- **Not deployed.** Deployment is one step, but it cannot be verified while Telegram
  rejects the token, and shipping a release that provably cannot answer is worse than
  holding it for a few minutes. It goes out as soon as the token is valid.
- **No GitHub sync this turn.** The sandbox repository's history (S3 auto-commits) and
  the GitHub repository's history have diverged, so a push needs an explicit decision
  rather than a force overwrite.
- **Phase 2 not started.** Phase gating: a phase is live-verified before the next begins.

## Next steps

1. Owner pastes a current `@ItzGCMbot` token through the secure secret form.
2. Deploy `dist/telegramWebhook.js` and confirm `/health` reports `0.5.0` and a verified
   bot identity.
3. Re-register the webhook with the stored secret and the documented `allowed_updates`.
4. Live acceptance in the owner's designated test group: `/start`, `/menu`, `/help`,
   `/cancel`, `/admin`, `/health`, language switch, AI mode switch, refusal for a
   non-owner.
5. Phase 2: community registration, real permission verification, Permission Doctor.
