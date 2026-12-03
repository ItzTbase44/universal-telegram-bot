# Build state

Production: **0.7.1** · phase 1 · deployed 2026-12-03
Source hash: 7586a1c24d8c2b05 · bundle SHA-256 a791eaddce762b71… · 267,645 bytes
Function: telegramWebhook (same URL, secret, token, allowed_updates)
Bot: @ItzGCMbot · owners 8435391488, 9052925280
Tests: 928 across 24 suites · typecheck clean

## Verified live
- Command menu, registration, owner authorization, multilingual menus.
- Communities: adda group -1005771704485, Itz Adda channel -1003911836508.
- DNA rollback (button and text) with journal rows and audit events; snapshot quarantine.
- GUARD event path, verified on a synthetic probe community (-1009999999001): three joins wrote
  three evidence rows and no incident; five more (eight in the window) wrote
  `guard.raid.elevated` with shield ELEVATED; a promotion wrote `membership.promoted` and did not
  count as a join; `/guard` answered; mode OFF was stored; a join after OFF wrote no evidence.
  All probe updates finished `done`.

## Automated only
- Event normalization and membership classification (24 suites total).
- Security mode store, evidence store states, raid pipeline, clone journal contract.
- Configuration integrity for all 16 DNA fields.

## Not verified live
- Smart Clone execution (needs a second registered group).
- Forum topic writes (Topics disabled).
- Moderation (no consenting test account).
- Forwarding delivery (no route configured).

## Not operational
- Captcha restriction, night-mode scheduling, automatic enforcement.
- RELAY interface, GATE, invite links, scheduler, broadcast, publishing, lockdown.
