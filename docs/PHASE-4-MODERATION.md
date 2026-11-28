# Phase 4 — Moderation and enforcement (source complete, NOT deployed, NOT activated)

Status: implemented and tested. Not deployed. No group is opted in. Nothing has ever
moderated a real member.

## The gate

A destructive action runs only when **all** of these hold:

1. `moderation_mode` is `active` (not `off`, not `dry`)
2. `enforcement_enabled` is true (the explicit per-group opt-in)
3. the group is registered and `active`
4. the bot holds the permission the action needs, verified fresh on every call
5. the target passes every protection check

Any missing answer denies. `moderation_mode` defaults to `off`, so an unreadable or
missing value can never enable a path.

## Protections

Checked in this order, most protective first:

| Check | Result |
|---|---|
| actor is not owner and not group admin | deny |
| actor is the target | deny |
| target is a bot | deny |
| target is an owner | deny |
| target status could not be read from Telegram | deny |
| target is a group admin | deny, unless an owner passes `force` |
| bot lacks restrict / delete permission | deny |

## Idempotency

Key: `chat:target:action:update_id`. It is checked before any Telegram call.

Two layers:
- **Cross-isolate:** the durable update claim already guarantees one execution per
  `update_id`. A retried update never reaches moderation twice.
- **Same-isolate:** an in-flight key set closes the window between the idempotency read
  and the Telegram call. Tested with two simultaneous identical calls: exactly one
  Telegram call.

## Dry run

Dry mode performs the full verification and produces a real plan, then records
`outcome: dry` with `telegram_ok: false`. It never calls Telegram and is never reported
as delivered.

## Failure honesty

If Telegram rejects the call, the event is `outcome: error`, `telegram_ok: false`, and no
restriction row is created. There is no path where a failed call is reported as success.

## Expiry recovery

Mutes and bans are recorded in `TelegramRestriction` with an expiry. `sweepExpired` lifts
only rows that are `active` and past due. Permanent restrictions have an empty expiry and
are never swept. Trigger with `/moderation sweep` (owner only); a scheduled sweep would
need a workflow, which does not exist yet.

## Warning threshold

Reaching the limit fires exactly once, when the count equals the limit. Later warnings do
not re-apply it, so nobody is punished twice. An unreliable count never triggers an action.

## Appeals

`/appeal <why>` records a member's appeal. `/appeals` lists pending appeals;
`/appeals accept|reject <id>` decides. Accepting does not lift the restriction
automatically: an administrator still runs `/unmute` or `/unban`, so lifting stays an
explicit, audited act.

## Tests

62 tests, all against a fake Telegram API. No real member was moderated.

Coverage: the full decision matrix (15 cases), duration parsing and expiry arithmetic,
allowed/dry/denied/error/duplicate paths, owner and bot protection, verification failure
failing closed, kick being ban-then-unban, restriction rows, unmute closing a row,
concurrent identical and concurrent distinct actions, and expiry sweep sparing future and
permanent restrictions.

## Known limitations

- **Never exercised against Telegram.** Every test uses a fake API. Real delivery is
  unverified and must be tested in a throwaway group before any activation.
- **Unmute restores a permissive set**, not a member's previous custom permissions.
- **Cross-isolate idempotency depends on the claim layer.** The in-flight guard is
  per-isolate only.
- **No scheduled sweep.** Expiry recovery needs an owner command or a future workflow.
- **Appeals do not auto-lift.** Deliberate: lifting stays a separate audited action.
