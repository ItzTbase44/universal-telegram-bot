
# Phase 2A.1 — Group Manager Foundation

Build 0.2.0. Read-only foundation: registration, configuration storage, permission
verification and the owner panel. No moderation action exists in this build.

## Storage primitives, measured

Before implementing the warning counter I measured `$inc` against the live platform.

| Test | Result |
|---|---|
| Single `$inc` | counter 0 → 1 |
| 10 concurrent `$inc` on one record | 10 succeeded, final 10, **0 lost** |
| 50 concurrent `$inc` on one record | 25 succeeded (quota), final 25, **0 lost** |
| Sequential `$inc` until refusal | 25, then `entity_update_bulk` rate limit |

**Guarantees:** `$inc` exists, is atomic, and loses nothing even when requests are
refused. It consumes the shared `entity_update_bulk` quota of 25 per 60s per caller
identity, which is app-wide.

**Consequence for warnings:** the primitive is safe, but it is quota-bound. Warning
increments must not be one bulk call per violation. The 2A.2 design will batch them
behind a per-chat token bucket and degrade to audit-only when the budget is short,
rather than dropping or double-counting. This is why no warning counter ships in 2A.1.

## Entities

| Entity | Purpose |
|---|---|
| `TelegramGroup` | One document per group, settings embedded to keep reads at one per group |
| `TelegramAdminRole` | Per-group admin/moderator grants (populated in 2A.2) |
| `TelegramWarning` | Per-user warning counters (populated in 2A.2) |
| `TelegramModerationAudit` | Config and moderation audit, 90 day retention |

`TelegramGroup` defaults are restrictive by construction: absent `dry_run` reads as
`true`, absent `enforcement_enabled` reads as `false`, absent `permissions_ok` reads as
`false`. There is no configuration state that enables moderation by omission.

## Cache safety model

Two tiers, because display and enforcement have different needs:

| Tier | TTL | Used for |
|---|---|---|
| display | 60s | panel rendering, cheap "is this registered" checks |
| enforce | 15s | pre-detection checks |

The decisive rule is not the TTL but this: **the enforcement path never trusts a cached
verdict**. Any destructive action re-reads the group with `getGroupForAction`, which
always hits storage. A stale cache entry can cause a detection attempt, never an action.
That is what makes unregistering immediately safe despite the 60s display TTL.

Fail-closed rules, each covered by a unit test:

- A failed read returns null and drops the entry. Stale data is never served.
- A failed permission check records `permissions_ok = false`.
- A failed Telegram permission lookup is treated as a missing permission, not a pass.
- No configuration means no moderation, never default-allow.

Emergency stop: `deleteWebhook` remains the only path that is immediate across every
isolate, because it stops updates arriving at all. Cache TTLs bound normal propagation
at 15s; they cannot make it instant.

## Per-message cost

Measured by sending plain messages into a registered group until the platform refused.

```
claimed=35 before refusal
implied reads per message = 70 / 35 = 2.00
```

Identical to the Phase 1 baseline. 2A.1 installs no message handler, so a clean message
costs the claim's 2 reads, 1 create and 1 update and nothing else. Adding one read per
message would have cut throughput from 35 to 23 per minute, which is why the cache exists.

## Verified behaviour

Unit tests (15 passing) cover cache tiers, invalidation, fail-closed reads, restrictive
defaults, and permission verification including the missing-right and API-failure paths.

Integration through the live webhook, with storage inspected afterwards:

| Case | Result |
|---|---|
| `/register` by a stranger | denied, audit `denied:/register` |
| `/register` by an anonymous admin (id 777000) | denied, not treated as owner |
| `/register` by owner | group created, `permissions_ok=false` recorded with the reason |
| `/register` again | `group.reregister`, `config_version` incremented |
| `/panel` by stranger | denied, audit `denied:/panel` |
| `/panel` by owner | rendered, delivered |
| Callback by stranger | refused |
| `/unregister` by owner | status `unregistered`, dry run forced on, features off |

Permission verification against a group the bot cannot see returns
`chat not found`, which is stored as `permissions_ok=false` rather than crashing the
command. That is the same path a real group with missing rights takes.

## Known limitations

- **Config propagation is bounded, not instant.** Cross-isolate cache invalidation is not
  available, so a display-tier change can take up to 60s to appear on another isolate.
  Enforcement is unaffected because it always re-reads.
- **`/unregister` on an already unregistered group** still increments `config_version`
  rather than reporting a no-op. Harmless, but it is a redundant write.
- **The panel is read-only.** No setting can be changed from it in 2A.1.
- **Registration cannot prove real permissions** without a group the bot is actually in;
  the missing-permission path is the one exercised here.
- Throughput is unchanged from Phase 1: 35 updates/min, read-bound.
