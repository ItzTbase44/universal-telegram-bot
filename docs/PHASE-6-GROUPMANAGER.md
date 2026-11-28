# Phase 6 — Advanced group manager (source complete, NOT deployed)

## Commands

`/groupinfo`, `/admins`, `/settings`, `/groupstats`, `/setlang` — owner or verified group
administrator, group only. They do not collide with `/rules`, `/welcome`, `/goodbye`,
`/antispam`, `/filters` or `/moderation`, which keep their existing behaviour.

## Live versus stored

Telegram is the source of truth. Title, description, type and member count are read live
on each call. A stored value is shown only when Telegram cannot answer, and then it is
labelled as stored. A failed read is reported as unavailable, never as zero.

## Settings

`/settings` shows every feature's state from the existing group config. `/settings
enable|disable` stops or resumes all automated features for the group by changing
`status`, which every module already checks. `/settings notify on|off` controls the bot's
own notifications. `/settings reset confirm` restores feature defaults: enforcement off,
filtering dry. Changing one feature never rewrites another, because every write is a
single-field patch through the shared `patchConfig`.

## Statistics

Four bounded reads, one per source: moderation events, active warnings, filter events,
welcome events. A read that hits its 200-row cap is reported as a **floor with an
unverified marker**, not a total. A failed read is zero and unverified.

**Message volume is not reported.** No reliable source exists for it, so the screen says
so instead of inventing a number.

## Roles

Bot-side roles are `group_admin`, `moderator` and `trusted`. **`owner` and `super_admin`
cannot be granted through the bot**; owner identity comes from configuration only. A
stored role never grants a Telegram permission: Telegram's administrator status is
re-read before any administrative action.

## Callback authorisation

Buttons carry `g:tog:<chatId>:<status|notify>`. A single shared function,
`authorizeCallback`, decides:

| Condition | Result |
|---|---|
| callback chat missing, or differs from the current chat | refuse |
| actor status could not be read | refuse |
| group not registered | refuse |
| actor is an owner | allow |
| actor is administrator or creator | allow |
| anything else | refuse |

Owner exemption does not bypass the chat check: an owner pressing a button forged for
another group is still refused.

## Language

`/setlang en|bn` is stored per group and applied to the Phase 6 screens. **Other commands
remain in English.** This is a partial implementation and is labelled as such rather than
implied to be complete.

## Tests

46 tests: language parsing and fallback, statistics exactness and truncation, failed-read
handling, role grantability, group isolation of roles, and twelve callback authorisation
cases including cross-group forgery.

## Limitations

- No message-volume statistic.
- Language covers the group manager screens only.
- Live Telegram reads are **unverified**: every test uses a synthetic client.
- Counts are capped at 200 rows per source per call.
