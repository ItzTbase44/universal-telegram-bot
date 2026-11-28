# Runtime notes

Two findings from live deployment that are not obvious from documentation. Both were
discovered by testing, not assumption.

## grammY must be imported from its web build

grammY's `package.json` maps the `node` export condition to a CommonJS build that requires
`abort-controller` and `node-fetch`. Deno resolves the `node` condition for `npm:grammy`,
so `new Bot(token).init()` failed with `AbortController is not a constructor`.

Import `grammy/web` instead. That build uses the platform's own `fetch` and
`AbortController`, which Deno 1.40.2 provides. `build.mjs` rewrites the specifier to
`npm:grammy@1.48.0/web` and refuses to emit a bundle otherwise.

## grammY 1.48 does not initialise inside handleUpdate

`bot.handleUpdate()` throws `Bot not initialized!` unless `botInfo` is known. Earlier
versions called `init()` implicitly. The entry now calls `await bot.init()` once per
instance and guards it with `bot.isInited()`.

A failed init returns 503 so Telegram retries, because the update was not processed. A
failed handler returns 200, because a 5xx there would make Telegram redeliver the same
broken update forever.

## Durable deduplication and its real limits

The first implementation kept a 10 minute in-memory map of `update_id` values. Testing
showed it works inside one warm instance and fails across instances: a third delivery of
one `update_id`, routed to a different instance, was processed again. In-memory state was
removed and is never the source of truth.

The claim store is now the `TelegramUpdate` entity. Every platform behaviour below was
measured with a probe:

| Property | Result |
| --- | --- |
| Unique constraint on `update_id` | None. 10 parallel creates all persisted |
| Client-supplied `id` | Ignored. Insert cannot act as a unique key |
| Atomic conditional bulk update | Yes. 1 of 10 parallel updates reported `updated: 1` |
| Bulk update rate limit | 25 per 60s per caller |
| Single `update`, `create`, `filter` | No limit hit at 40 to 60 calls |
| Create plus read arbitration, no atomic step | Unsafe. 2 executions out of 12 concurrent |

### How claiming works

1. Read existing records for the `update_id`.
2. If any record is `done` or `failed`, stop. The update already ran.
3. If any record is `processing` inside its 120 second lease, stop. Another instance owns it.
4. Otherwise create a `pending` record, re-read, and elect the canonical record (earliest
   `created_date`, ties broken by id) so every instance agrees on the same winner.
5. Claim it with one atomic conditional bulk update from `pending` to `processing`. Exactly
   one caller gets `updated: 1`.
6. A `processing` claim older than the lease may be taken over, which is the recovery path.
7. Finish with a single-record `update`, not the rate-limited bulk call.

### Why arbitration was rejected

Electing a winner from create plus read, with no atomic step, produced 2 executions out of
12 concurrent requests. It is cheaper but not safe, so the atomic bulk update stayed.

### Consequence

Sustained throughput is about 25 updates a minute because of the bulk update ceiling. Past
that the function returns 503 and Telegram retries, which is the correct failure mode: an
update is delayed, never sent twice.

## Production readiness audit (build 0.1.6)

Measured on 2026-11-29 against the deployed function, not inferred from docs.

### Deployment provenance

The build injects `sourceHash`, a SHA-256 over `src/` and `build.mjs`, and the webhook
health payload returns it. A clean clone of the committed revision rebuilt to a
byte-identical artifact with the same hash (`57b7984775d0397d`), so a deployment can be
traced to an exact source revision.

### Rate limit scope

`entity_update_bulk` allows 25 calls per 60 seconds **per caller identity**, not per
function instance. Proven by exhausting the budget inside `bulkProbe`, then observing the
separate `telegramWebhook` function refused with the same limit. In this architecture every
function call shares one service token, so the budget is effectively app-wide.

Consequence: about 25 updates per minute, because each claim costs one bulk update.
Past that the webhook returns 503 and Telegram retries, so updates are delayed rather than
duplicated.

### Reducing bulk usage (not yet implemented)

An uncontended update does not need the atomic arbiter. Proposed fast path: create the
record directly as `processing`, settle, re-read, and skip the bulk compare-and-set when
exactly one record exists for that update ID. Only genuine contention pays for the CAS.
A later duplicate always sees the earlier live record and is rejected without any bulk
call, so correctness is preserved while ordinary traffic costs zero bulk updates.
This would move the ceiling from roughly 25 updates per minute to the read/create limits,
which were not reached at 40 to 60 calls. It needs the same concurrency suite re-run before
being trusted.

### Scheduled cleanup

Verified by temporarily setting a 5-minute schedule: the workflow fired itself at
21:55:00 UTC with trigger `scheduled`, completed in 1668 ms, and invoked
`cleanupTelegramUpdates`. The daily 03:00 Asia/Riyadh schedule was restored afterwards.

### Cleanup safety

Cleanup filters on `state` plus `expires_at < now`, so it only ever removes records whose
retention has already elapsed. Proven with two `processing` records: the one expiring in
2026-12 survived, the one expiring in 2020 was deleted.

### Recovery risk

The lease is 120 seconds. If a handler runs longer than that, another instance may reclaim
the update and both would run, producing a duplicate side effect. Handlers are currently
sub-second, so this is theoretical, but it becomes real once a feature performs slow
network work inside the handler.

### Owner authorization

Owner identity comes from `TELEGRAM_OWNER_IDS` and is checked with `ownerIds.includes`.
The webhook acknowledges an update regardless of who sent it, because the gate runs inside
the handler, so the HTTP response cannot distinguish an allowed command from a denied one.
Denial is only observable in the Telegram reply itself.
