# Build state

Production: **0.6.9** · phase 1 · deployed 2026-12-03 · source hash 6a9dd31e6555d391
Function: telegramWebhook (same URL, same secret, same bot token, allowed_updates unchanged)
Bot: @ItzGCMbot · owners 8435391488, 9052925280
Tests: 734 across 19 suites · typecheck clean

## Verified live
- Command menu: 13 private, 3 group, 28 group-admin, 11 owner commands; en/bn/ar
  descriptions; commands menu button; read back with getMyCommands.
- Communities: adda group -1005771704485 and Itz Adda channel -1003911836508 registered,
  bot administrator, automatic discovery on promotion.
- DNA: `/setlang` writes a snapshot against the real chat id; version numbering matches the
  community; button rollback and `/dna restore` both change settings, increment the version,
  write a snapshot, a journal row and an audit event.
- Templates: business template applied to the test group, journaled, snapshot written.
- Forum topics: negative path only (the test group has no Topics enabled).
- Journal: seven states, intent before side effects, UNCERTAIN never retried.

## Not verified live
- Smart Clone execution: needs a second registered group as a source.
- Forum topic writes: needs Topics enabled in a test group.
- Moderation journaling: no authorised member to moderate.
- Join request flows and channel publishing.

## Open
- Phase 3 (NEXUS GUARDIAN: GUARD, RELAY, GATE) not started.
- Forwarding, broadcast, scheduled publishing, channel posting and join approval still rely
  on their own duplicate protection rather than the journal.
