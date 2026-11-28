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
