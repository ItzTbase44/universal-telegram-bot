# Build state

Production: **0.6.10** · phase 1 · deployed 2026-12-03 · source hash 80cbfdb1f1143f49
Function: telegramWebhook (same URL, same secret, same bot token, allowed_updates unchanged)
Bot: @ItzGCMbot · owners 8435391488, 9052925280
Tests: 807 across 20 suites · typecheck clean

## Verified live
- Command menu: 13 private, 3 group, 28 group-admin, 11 owner commands; en/bn/ar
  descriptions; commands menu button; read back with getMyCommands.
- Communities: adda group -1005771704485 and Itz Adda channel -1003911836508 registered,
  bot administrator, automatic discovery on promotion.
- DNA: snapshots carry the community's own version; button rollback and `/dna restore` both
  change settings, increment the version, write a snapshot, a journal row and an audit event.
- Snapshot quarantine: 6 orphans quarantined on the first press, 0 on the second, 10 snapshot
  rows retained, adda group history intact at versions 9 to 12.
- Templates: business template applied to the test group, journaled, snapshot written.

## Automated only
- Configuration integrity: full round trip plus a single-field patch test for all 16 DNA
  fields, channel patching, user mapping, fail-closed defaults, orphan filtering.
- Moderation journaling, forum topic journaling, relay copy journaling.

## Not verified live
- Smart Clone execution: needs a second registered group as a source.
- Forum topic writes: needs Topics enabled in a test group.
- Moderation: no authorised member to moderate.
- Forwarding: no forward route configured.

## Open
- Phase 3 (NEXUS GUARDIAN: GUARD, RELAY, GATE) not started.
- Broadcast, lockdown, join request, invite link and channel publishing modules are unbuilt.
