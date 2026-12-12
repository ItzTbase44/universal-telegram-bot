# NEXUS INFINITY — Requirement acceptance matrix

Build 0.9.12 · 2026-12-12 · source hash 35c72a09656c9820 · 464,897 bytes · manifest 018f404cf622ebef
· 1581 tests across 40 suites · typecheck clean.

Statuses are separate dimensions, not a ladder that is assumed: IMPLEMENTED (code exists and runs),
UNIT_TESTED, INTEGRATION_TESTED (real bot object, fake Telegram API, stored side effects),
LIVE_VERIFIED (observed in production against stored rows), PRODUCTION_ENABLED (reachable by a real
user with authorization), BLOCKED (external prerequisite outstanding).

## This build's verified additions

| Requirement | Implemented | Unit | Integration | Live | Evidence |
|---|---|---|---|---|---|
| Centralized AI target resolver (names, not model ids) | yes | yes | yes | yes | live proposal stored `destChatId -1003911836508` resolved from the words "Itz Adda"; the model sent 0 |
| Ambiguity never guessed (inline selection) | yes | yes | yes | no | two identical titles produce `NEEDS_TARGET`; confirm refused until a target is bound |
| Invalid/unknown/unauthorized target refused | yes | yes | yes | yes | live refusal "a target id of 0 is not a real community" before the fix; unknown ids refused after it |
| Rule ids resolved from stored routes | yes | yes | yes | no | invented `r9` refused, `r1` resolved from text, confirm disabled the route |
| Confirmed Copilot execution end to end | yes | yes | yes | yes | live proposal COMPLETED, journal `ai:pmxkr160bxa89`, real Studio draft `DRAFT`, dest `-1003911836508` |
| Replay / expiry / tamper / identity / revocation | yes | yes | yes | yes (replay) | replay left draft count at 2; other guards integration-tested |
| Base44-native durable scheduler | yes | n/a | yes | yes | job persisted → workflow fired 18:20:01 UTC with no Telegram traffic → claimed → COMPLETED 18:20:02 → 18:25 tick did not re-run it |
| Consequential scheduled jobs stay disabled | yes | n/a | yes | yes | `studio.publish` job became PAUSED with the reason recorded; future-dated job untouched |
| AES-256-GCM invite encryption active | yes | yes | yes | yes | `/ping` owner self-test recorded `allowed`: key v1, round trip passed, wrong-tenant decrypt rejected |
| Invite storage encrypted, no plaintext | yes | yes | yes | no | GATE stores ciphertext + iv + key version only when a key is present; live invite creation not run (would create a real link) |

## Twelve-engine position

| # | Engine | State | Note |
|---|---|---|---|
| 1 | NEXUS AI | LIVE_VERIFIED | Native provider (999 ms probe), retrieval-first (17 read-only tools), 5 write capabilities, proposals, target resolver |
| 2 | NEXUS GUARD | INTEGRATION_TESTED + live reads | Smart Shield state read live; punitive automation remains gated |
| 3 | NEXUS COMMUNITY | LIVE_VERIFIED | adda group -1005771704485 and Itz Adda -1003911836508 registered and read by the resolver |
| 4 | NEXUS RELAY | INTEGRATION_TESTED | Real delivery BLOCKED: needs a consenting human message for r1 |
| 5 | NEXUS GATE | INTEGRATION_TESTED | Real join approval BLOCKED: needs a real join request |
| 6 | NEXUS FLOW | INTEGRATION_TESTED + live manual run | Event execution verified in the production-entry suite |
| 7 | NEXUS STUDIO | LIVE_VERIFIED (draft) | Publishing BLOCKED: needs explicit authorization for NEXUS_STUDIO_TEST_080 |
| 8 | NEXUS VAULT | INTEGRATION_TESTED | Real retrieval BLOCKED: needs an authorized test file |
| 9 | NEXUS INSIGHT | INTEGRATION_TESTED | Reports and CSV covered by tests |
| 10 | NEXUS SUPPORT | LIVE_VERIFIED | Ticket lifecycle verified in an earlier build |
| 11 | NEXUS COMMAND | LIVE_VERIFIED | Menu, RBAC and callback sweep |
| 12 | NEXUS CORE | LIVE_VERIFIED | Webhook, journal, health, and now the native scheduler tick |

## Outstanding external prerequisites (all four are owner actions)

1. `NEXUS_STUDIO_TEST_080` publish to Itz Adda — needs explicit authorization.
2. RELAY r1 delivery — needs one consenting human message containing `NEXUS_RELAY_TEST_074`.
3. GATE live approval — needs a real join request in adda group.
4. VAULT live retrieval — needs an authorized test file.

## Known limitations, stated plainly

- The scheduler claim is write-then-read-back, not compare-and-set. The entity API has no CAS, so
  mutual exclusion under true concurrency is not proven. That is exactly why only side-effect-free
  job types execute and every consequential type is forced to PAUSED.
- Cron granularity is 5 minutes, so a job can run up to 5 minutes after its `run_at`.
- A tick that dies mid-job leaves a CLAIMED row; the next tick reclaims it after the 2-minute TTL.
  A job interrupted between an external effect and its completion write would be retried, which is
  why external effects are disabled.
- `destChatId` remains in the model's response schema so a model can name an id it already knows;
  the directory must confirm it and a zero or unknown value never becomes executable.
