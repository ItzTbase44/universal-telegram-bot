# Warning System (build 0.4.0)

## Why there is no counter

The first design used a counter incremented with `$inc`. It was rejected because a
counter plus a queue is two writes with no transaction between them, and the platform
provides no unique constraint, so "increment exactly once" could not be guaranteed.

This build stores one row per violation and derives the count at read time:

```
count = distinct update_id where state = active and expires_at > now
```

No counter exists, so a counter and its events cannot diverge.

## What is guaranteed, and what is not

**Guaranteed:** the count is a function of the set of distinct `update_id` values among
active rows, evaluated at read time. Re-executing a handler cannot change it, because a
duplicate row carries the same `update_id`.

**Not guaranteed:** exactly one row per violation. Rows can duplicate after a retry, and
that is harmless by construction.

**Not guaranteed:** no lost warnings. If the create fails, the warning is lost. The
command reports the failure and writes an audit row with `outcome: error`; it never
reports success. Under-count is possible; over-count is not.

## Pagination, measured

A probe against live storage found that **offset pagination is not supported**:
`filter({...}, {limit: 2, skip: 2})` returned the same rows as page one. `sort:
"-created_date"`, `has_more`, and `$gt`/`$lt` on date strings all work.

Counting therefore pages with a `created_date` cursor (`$lte`, deduplicated by id), not
with `skip`. A count is only presented as fact when paging completed. When it cannot
complete, the result is marked unreliable and `/warnings` says so:

- `page_cap_reached` — more than 5 pages of 200 rows
- `cursor_stalled` — the cursor cannot advance past tied timestamps
- `storage_unavailable` — the read failed

An unreliable count is shown as "unverified" and described as a lower bound, never as a
total.

## Revoking

Duplicate rows for one `update_id` are expected. Revoking a single copy would leave the
warning active and the count unchanged, so `/unwarn` revokes **every** active copy of the
newest `update_id`. Ordering is newest first, with id as a deterministic tie-break
because `created_date` can tie at millisecond precision.

## Quota

| Resource | Limit | Warnings use |
|---|---|---|
| `entity_update_bulk` | 25 / 60s | **0** |
| create | 80 / 60s | 1 per violation |
| filter read | 70 / 60s | 0 per clean message; 1 per count |

Warnings spend no bulk quota, so the full 25/60s stays reserved for claim CAS recovery.
Clean messages still cost 2.00 reads (measured: 35 claims before refusal, unchanged from
0.3.0).

## Commands

| Command | Who | Notes |
|---|---|---|
| `/warn <id> [reason]` or reply | owner or group admin | rejects the bot, self, owners, admins, and unverifiable targets |
| `/warnings <id>` or reply | owner or group admin | marks the count unverified when paging is incomplete |
| `/unwarn <id>` or reply | owner or group admin | revokes the newest warning and all its duplicate copies |

All three are group-only, refuse anonymous and channel senders, and are scoped to the
current group. No mute, kick, ban or delete exists in this build.

## Known limitations

- **Enforcement does not exist.** Reaching the warn limit does nothing. That is Phase 4.
- **The success path is not covered by live delivery.** A real group with a real
  non-admin member was not available, so issuance was verified against real storage
  through the shipped repository class rather than through a delivered Telegram message.
- **Target validation fails closed.** If Telegram cannot confirm a member's status, the
  warning is refused rather than risk targeting an administrator.
- **Counts cost one read.** `/warnings` and the count shown after `/warn` each spend one
  read from the shared 70/60s budget.
