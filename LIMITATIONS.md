# Limitations

Everything here is a known, accepted limit. None of it is hidden behind a passing status.

## Never tested against Telegram

No group has ever received a welcome, a filter action, or a moderation action from this
source. Every test drives a fake Telegram API. **Phase 1 live group delivery remains
pending** and is not counted as passed.

## Deployment

The bundle is roughly 80 KB and growing. Build 0.4.0 was deployed by pasting ~34 KB in
chunks into `deploy_backend_function`. That path will not carry a 1.0.0 bundle. A
supported modular deployment strategy must be chosen before release; none is implemented
and none is claimed.

## Platform

- No unique constraint, no transactions, no native background job runner.
- Conditional bulk update is atomic but capped at 25 calls per 60 seconds per caller.
- Reads are capped at about 70 per minute per caller, which bounds throughput.
- Exactly-once processing is not claimed. Crash recovery is at-least-once.
- No 24/7 guarantee and no unlimited capacity.

## Features

- **Scheduling:** no unattended scheduler exists. A scheduled message needs either a
  manual trigger or a Base44 workflow, and that distinction will be stated wherever it
  applies. No fake 24/7 scheduler.
- **Channels:** channel post updates may need `allowed_updates` changes, which are
  forbidden without separate approval. Will be reported as a blocker, not worked around.
- **Forwarding:** protected content cannot be forwarded and will be reported as
  unsupported rather than retried silently.
- **URLs:** no network lookup, so shorteners are judged by their own host.
- **Moderation:** unmute restores a permissive set, not a member's previous custom
  permissions. Expiry recovery has no scheduled sweep.
- **Appeals:** accepting an appeal does not lift the restriction; an administrator must
  still run the unmute or unban.
- **Welcome:** plain text templates only.

- **Group statistics** cap at 200 rows per source and mark the result unverified when
  truncated. Message volume is not reported at all, because no reliable source exists.
- **Language** covers the Phase 6 screens only. Other commands are English.

- **Channel post monitoring does not work in production.** `channel_post` and
  `edited_channel_post` are absent from `allowed_updates`, and changing that is forbidden
  without separate approval. The handlers exist and are tested with mock updates; no live
  channel post has ever been observed.
- **Channels** have no unique constraint, so duplicate registration prevention is a read
  before write. A race could create two rows; reads resolve them the same way.

- **Forwarding from a channel source does not work**: `channel_post` is not delivered.
- **Albums are not forwarded as albums.** Each item is copied separately.
- **Exactly-once forwarding is not claimed.** Dedupe is a read before write with no unique
  constraint; an uncertain delivery is left uncertain rather than retried.
- **Forward rate limiting is per isolate**, not global.

## Caches

Configuration caches have no cross-isolate invalidation. A stale entry can cause a late
or missed detection, never an action: every destructive path re-reads.
