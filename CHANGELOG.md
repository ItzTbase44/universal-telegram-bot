# Changelog

Production is build **0.4.0**. Everything below marked "source" is committed but not
deployed, and the live bot does not expose it.

## Unreleased — build 1.0.0 (source only)

### Phase 8 — multi-route auto forward
Independent routes, media and keyword filters, keep/custom/strip captions, per-route
dedupe that fails closed, and honest delivery states including `uncertain` for outcomes
that may have landed. Six owner-only commands. Channel sources blocked by
`allowed_updates`. 65 tests.

### Phase 7 — advanced channel manager
Channel registration, verification, settings, isolation and post event logging. Six
owner-only commands. **Channel post monitoring is blocked: `channel_post` is not in
`allowed_updates` and that configuration has not been changed.** 57 tests.

### Phase 6 — advanced group manager
`/groupinfo`, `/admins`, `/settings`, `/groupstats`, `/setlang`. Live Telegram reads for
group data, per-group language, grantable roles limited to group_admin/moderator/trusted
(owner is never grantable), a shared callback authorisation function, and honest
statistics that mark truncated counts unverified. 46 tests.

### Phase 5 — welcome, goodbye and rules
Welcome and goodbye templates with validated variables, safe HTML escaping, single-pass
substitution, username fallback, optional Rules button and join-message cleanup, plus
`/setrules`. Delivery is logged as sent, skipped or failed. 25 tests.

### Phase 4 — moderation and enforcement
Delete, mute, unmute, kick, ban, unban, durations, warning threshold, expiry recovery,
appeals, history and audit. A destructive action requires an active mode, an explicit
per-group opt-in, a registered group, fresh Telegram permissions and a target passing
every protection. Defaults to off. Nothing has moderated a real member. 62 tests.

### Phase 3 — content filters
Offline URL and domain analysis, invite detection, keyword and regex rules, contact and
forward detection, media restrictions. Unsafe regex is refused before compilation. 64 tests.

### Phase 2 — anti-spam and anti-flood
Eight detectors with bounded in-memory windows. Clean messages cost one cached read.
Nothing acts on a detection. 22 tests.

## 0.4.0 — production
Warning system, group registration, owner panel, audit trail, durable update
deduplication. Rollback point, tagged `v0.4.0` (commit `b2a84e8`).
