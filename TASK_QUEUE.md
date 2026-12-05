# Task Queue

Ordered by priority. Status values: NOT_IMPLEMENTED, IMPLEMENTED, UNIT_TESTED, INTEGRATION_TESTED,
SYNTHETIC_VERIFIED, LIVE_VERIFIED, PRODUCTION_ENABLED, BLOCKED.

| ID | Engine | Pri | Task | Status | Next action |
| --- | --- | --- | --- | --- | --- |
| T-001 | Core | P1 | Permanent dual super owners | LIVE_VERIFIED | fix UNCERTAIN misclassification for business errors |
| T-002 | Core | P1 | Delegated owner add/remove | LIVE_VERIFIED | journal premium grants |
| T-003 | Core | P1 | Granular 11-role RBAC + per-engine permissions | NOT_IMPLEMENTED | design permission keys per engine |
| T-004 | Relay | P2 | Real member-message forwarding test | BLOCKED | owner activates r1, human sends NEXUS_RELAY_TEST_074 |
| T-005 | Relay | P2 | UI toggles for link/forwarded/limit filters | NOT_IMPLEMENTED | add rule-card buttons |
| T-006 | Guard | P2 | Smart Shield persistence + history | NOT_IMPLEMENTED | event-sourced transitions |
| T-007 | Guard | P2 | Captcha sessions and inline verification | IMPLEMENTED (logic) | wire to join events, keep restriction off |
| T-008 | Guard | P2 | Lockdown preview + journalled setChatPermissions | NOT_IMPLEMENTED | build with permission snapshot |
| T-009 | Gate | P2 | Successful approval live test | BLOCKED | consenting account join request |
| T-010 | Gate | P2 | Encrypted invite link store | BLOCKED | managed key decision |
| T-011 | Community | P2 | Smart Clone live execution | BLOCKED | second registered group |
| T-012 | Community | P2 | Forum topic writes | BLOCKED | forum-enabled supergroup |
| T-013 | AI | P3 | Provider integration | BLOCKED | provider credential |
| T-014 | Flow | P3 | Workflow engine | NOT_IMPLEMENTED | after Guard completion |
| T-015 | Studio | P3 | Publishing composer | NOT_IMPLEMENTED | — |
| T-016 | Vault | P3 | File registry | NOT_IMPLEMENTED | — |
| T-017 | Insight | P3 | Reports | NOT_IMPLEMENTED | — |
| T-018 | Support | P3 | Tickets | NOT_IMPLEMENTED | — |
| T-019 | Core | P4 | Durable scheduler | BLOCKED | external backend approval |

## T-002b — make write failures visible (next)

Status: NOT_STARTED. Owner: agent. Priority: P0.
The system-event sink and the journal store must return or record their failure reason instead of
logging a warning. Acceptance: one probe produces a stored row explaining a rejected write.


## T-020 RBAC eleven-role matrix — DONE (0.7.9)

Acceptance: matrix unit-tested (escalation, suspension, aliases), /roles and /setrole live-verified,
root re-role refused with no journal row.

## T-021 Canonical fixture builder — DONE (0.7.9)

Acceptance: builders for all eight update kinds; malformed command flagged fixture-invalid; tests prove
the missing bot_command entity is caught before it can be read as a bot defect.

## T-022 Smart Shield persistence — OPEN (next)

Acceptance: persistent state (level, previous, since, expires, actor, policy, incident), transition
history, expiry handling, /guard surface showing real state.


## T-022 Smart Shield persistence — DONE (0.8.0)

Acceptance: level/previous/evidence/actor/policy/since/expiry/recovery persisted per community;
expiry computed on read; /guard console transition journalled with read-back; live row verified.

## T-023 NEXUS STUDIO vertical workflow — DONE (0.8.0)

Acceptance: draft persisted before the Telegram call, preview, explicit confirm, journal
studio.publish, history; UNCERTAIN recorded and never auto-retried. Live: /studio menu responds.
Note: a real publish was NOT performed (irreversible) — pending an authorized channel post.

## T-024 SUPPORT tickets — OPEN (next)
## T-025 VAULT file manager — OPEN (next)


## T-024 NEXUS SUPPORT — DONE (0.8.1)
Acceptance: five statuses, illegal transitions refused, thread capped at 40, read-back on status
writes, tenant confidentiality. Live: OPEN -> RESOLVED -> CLOSED with closed_at.

## T-025 NEXUS VAULT — DONE (0.8.1)
Acceptance: register by Telegram reference, duplicate by file_unique_id, search/tag/category,
rename, soft delete, honest retrieval failure, tenant isolation. Live: /vault add state reached.

## T-026 STUDIO publish of NEXUS_STUDIO_TEST_080 — BLOCKED (owner confirmation)
Draft 6b136f07ddb2be465ce4428b reached DRAFT then discarded after verification. A real publish to
-1003911836508 needs explicit owner authorization.

## T-027 NEXUS INSIGHT — OPEN (next)
## T-028 NEXUS FLOW — OPEN


## T-027 NEXUS INSIGHT — DONE (0.8.2)
Acceptance: ranges today/7d/30d/all, sections overview/security/moderation/delivery/people/journal,
CSV export, honest capped/unavailable markers, 13 metric sources wired from real entities, unit
tests for ranges, counts, coverage, breakdowns and digest.

## T-028 NEXUS FLOW — DONE (0.8.2)
Acceptance: wizard create (durable draft), preview, save disabled, enable, pause, delete confirm,
manual run journalled, run history, emergency stop, dedupe fail-closed, loop depth budget, synthetic
chat guard. Live evidence: create DISABLED -> ACTIVE -> run COMPLETED -> DISABLED.

## T-026 STUDIO publish NEXUS_STUDIO_TEST_080 — BLOCKED (owner confirmation)


## T-029 STUDIO media publishing — NOT_STARTED (evidence recorded)
Attempted 0.9.0: media-aware drafts (media_kind + file_id), sendPhoto/sendVideo/sendDocument/
sendAudio publish path, and a media capture handler in the compose state. The production-entry
integration test did not observe a draft row for a photo message, so the capture handler is not
reached through the real entry point. Cause not yet isolated (candidate: filter registration
precedence for message:photo in the compose state, or the channel destination lookup inside the
handler). Code was reverted before release: production must never carry an unverified path.
Next executable action: reproduce locally with a minimal bot that registers only the media filter,
confirm grammY filter-array matching, then re-add capture with the assertion first.
