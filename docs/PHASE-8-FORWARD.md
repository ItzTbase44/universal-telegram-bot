# Phase 8 — Multi-route auto forward (source complete, NOT deployed)

## Status

Group-to-group forwarding is implemented and testable. **Channel sources are blocked**:
`channel_post` is absent from `allowed_updates`, so a channel-sourced route can never
fire in production. The hook is registered so the source is complete, but nothing claims
it works.

## Routes

Each route is its own object with a stable id (`r1`, `r2`, ...), its own source,
destination, filters and caption mode. One source can feed many destinations and many
sources can feed one destination; both are tested. Duplicate source-to-destination pairs
return the existing route instead of creating a second one.

## Filtering

Media allowlist, include keywords, exclude keywords, and three caption modes: `keep`,
`custom` (literal text, no variables so nothing from the message can be injected), and
`strip`. Exclude wins over include.

## Delivery and honesty

`copyMessage` is used, so media is copied without re-upload. The outcome is recorded as:

| Status | Meaning |
|---|---|
| `sent` | Telegram returned a message id |
| `failed` | A permanent rejection (403, chat not found, no rights) |
| `uncertain` | The request may have landed: timeout, network error, unknown error |
| `skipped` | Reserved; filter misses are not written at all |

**An uncertain result is never retried and never reported as failed.** Retrying could
double-deliver; reporting it as failed would be a false claim. Only a clearly retryable
failure (429) is retried, and only while attempts remain.

## Duplicate prevention

Key: `routeId:sourceChatId:sourceMessageId`, checked before any Telegram call. An
unreadable store **fails closed** and treats the message as already delivered.

There is no unique constraint on the platform, so this is a read before write. Combined
with the durable update claim, a duplicate is very unlikely, but **exactly-once delivery
is not claimed**.

## Rate limiting

20 copies per destination per 60 seconds, held in memory per isolate. A throttled
delivery is recorded as failed with reason `destination rate limited`, not silently
dropped.

## Cost

The route lookup is cached per source chat for 60 seconds, including an empty result, so a
message in a chat with no routes costs **zero additional reads**. A cache miss costs one
read per source chat per minute.

## Commands

`/forward`, `/addroute`, `/routes`, `/editroute`, `/delroute`, `/routeinfo` — owner only.
The bot must administer the destination, verified with Telegram at creation time.

## Tests

65 tests: media typing, every filter path, caption modes, dedupe key identity, failure
classification, retry policy, route creation, duplicate routes, one-to-many and
many-to-one, per-route isolation of patches, disable, event dedupe, and fail-closed
behaviour for both stores.

## Limitations

- **Channel sources blocked** (`channel_post` not delivered).
- **Album grouping is not preserved.** Each item of a media group is forwarded as its own
  message, because the Bot API offers no album-level copy.
- **Protected content** cannot be copied; the copy fails and is recorded as failed, never
  as success.
- Rate limiting is per isolate, not global.
- Route cache has no cross-isolate invalidation: a new route can take up to 60 seconds to
  take effect on another isolate.
