
## Zero-bulk fast path experiment (build 0.1.7)

Measured 2026-11-29 against an isolated harness (`claimHarness`) built from the same
`src/lib/updates.ts` the production webhook uses, then against the deployed webhook.

### What changed

Claims are now created already in `processing` state, so a later duplicate is rejected
by a single read instead of by a compare-and-set. The atomic CAS is preserved and is
used only to recover a stale claim (expired lease or legacy `pending` record).

### Why only one request can conclude it is alone

A request always observes its own create before its own re-read. If request A re-reads
before B's create lands, then B's re-read necessarily happens after A's create, so B
sees two records and loses. Both requests cannot re-read before either create, because
that requires each create to follow its own read while also preceding the other's read,
which is a cycle. This is a visibility argument, not an atomicity assumption, and it is
the one thing the concurrency tests exist to falsify.

### Measured platform limits (per caller identity, shared by every function)

| Operation | Limit |
|---|---|
| `entity_list` (read) | 70 per 60s |
| `entity_create` | 80 per 60s |
| `entity_update_bulk` | 25 per 60s |
| single `update` | no limit hit at 40 |

### Concurrency results

| Test | Executions | Bulk used |
|---|---|---|
| 2 concurrent, same update_id | 1 | 0 |
| 10 concurrent, same update_id | 1 | 0 |
| 50 concurrent, same update_id | 1 | 0 |
| 10 concurrent distinct | 10 of 10 | 0 |
| 25 concurrent distinct | 25 of 25 | 0 |
| 50 concurrent distinct | 20 of 50, rest refused | 0 |
| Mixed, 10 requests over 3 ids | 3 | 0 |

The 50-distinct case fails on the read limit, not on correctness: 50 concurrent claims
need 100 reads and the budget is 70.

### Actual throughput

Sequential distinct updates until refusal: **35 claims before `entity_list` refused**,
up from 25 under the bulk-bound design. The improvement is real but modest, because
removing the bulk bottleneck promoted reads to the binding constraint at two reads per
uncontended claim.

### CAS fallback

Triggered only on stale-claim recovery, verified: an expired lease was reclaimed with
`attempts: 2` and `bulk_used: 1`. Normal and duplicate traffic used zero bulk calls.

### Remaining limitations

- Two reads per uncontended claim caps sustained throughput at roughly 35 updates/min.
  A create-first variant with a single read would roughly double it, at the cost of one
  junk record per duplicate.
- 50 simultaneous distinct updates cannot be served inside one minute.
- Refusals return 503 so Telegram retries; an update is delayed, never duplicated.
- Crash recovery remains at-least-once after the 120s lease expires.
- Not exactly-once, and no availability or capacity guarantee.
