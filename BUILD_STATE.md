# Build state

Production: **0.7.0** · phase 1 · deployed 2026-12-03
Source hash: 043eaa7bff5d7bb9 · bundle SHA-256 dad7de24ee155acf3c8bcd1a926ecb8fa3eec947269ccad85d55c2f1a1ae1fee
Bundle: 256,235 bytes · function telegramWebhook (same URL, secret, token, allowed_updates)
Bot: @ItzGCMbot · owners 8435391488, 9052925280
Tests: 872 across 22 suites · typecheck clean

## Verified live
- Command menu: 13 private, 3 group, 28 group-admin, 11 owner; en/bn/ar; read back with getMyCommands.
- Communities: adda group -1005771704485, Itz Adda channel -1003911836508; bot administrator.
- DNA: snapshots carry the community version; button rollback and `/dna restore` verified with
  real settings changes, journal rows and audit events.
- Snapshot quarantine: 6 orphans quarantined, idempotent, all rows retained.
- 0.7.0 smoke: /health, /reliability, capability matrix callback and /dna show all processed
  through the live webhook with no handler error.

## Automated only
- Smart Clone execution and its journal contract (success, refusal, timeout, repeat).
- Configuration integrity for all 16 DNA fields, channel patch, user mapping, fail-closed defaults.
- GUARD foundations: raid, shield, captcha, night mode.
- Moderation, topic and relay journaling.

## Not verified live
- Smart Clone execution: needs a second registered group.
- Forum topic writes: Topics disabled in adda group.
- Moderation: no consenting test account.
- Forwarding delivery: no route configured.

## Open
- GUARD is not wired to events; RELAY UI and GATE are not built.
- Broadcast, scheduled publishing, channel publishing, join requests, invite links, lockdown
  remain unimplemented.
