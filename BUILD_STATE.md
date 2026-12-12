# Build state

Production: **0.7.2** · phase 1 · deployed 2026-12-03
Source hash: b21c0f063f4ea815 · bundle SHA-256 3cd6228b629b9136… · 279,674 bytes
Webhook allowed_updates: message, callback_query, my_chat_member, chat_member, chat_join_request
Bot: @ItzGCMbot · owners 8435391488, 9052925280
Tests: 979 across 25 suites · typecheck clean

## Verified live
- Command menu, registration, owner authorization, multilingual menus, webhook secret (401 on forgery).
- Communities: adda group -1005771704485, Itz Adda channel -1003911836508.
- DNA rollback with journal rows and audit events; snapshot quarantine.
- GUARD event path on probe community -1009999999001 (joins, raid incident, promotion, mode OFF).
- GATE: a join request on the probe community was recorded as `gate.join_request` with its
  invite link name; `/gate` answered in adda group; approving a user with no request produced
  `gate.approve` FAILED `HIDE_REQUESTER_MISSING`, a definite refusal, not retried.
- Webhook now subscribes to chat_join_request; getWebhookInfo confirms all previous types
  preserved and 0 pending updates dropped.

## Automated only
- 979 tests across 25 suites: events, evidence, security modes, raid/shield/captcha/night logic,
  GATE store, policy, invite validation, test isolation, clone journal, configuration integrity.

## Not verified live
- Smart Clone execution (needs a second registered group).
- Forum topic writes (Topics disabled).
- Moderation (no consenting test account).
- Forwarding delivery (no route configured).
- Automatic join approval (no community has it enabled).

## Not operational
- Captcha restriction, night-mode scheduling, automatic enforcement, durable scheduler.
- RELAY control center, invite link revocation, broadcast, publishing, lockdown.

## 0.7.3 (2026-12-05)

- Webhook subscriptions: message, edited_message, channel_post, edited_channel_post, callback_query,
  my_chat_member, chat_member, chat_join_request. Delivery reacts only to new messages, so an edit cannot
  duplicate a post.
- RELAY control center and route model (delivery mode, caption prefix and suffix) deployed and live-tested
  as described in LIMITATIONS.md.
- 988 tests across 26 suites, typecheck clean, bundle sha256 b5eaa352eab98555, source hash 0ebda39d816010fb.

## 0.7.9 (2026-12-05)

Hash 7edf940b66989bfe, bundle 321,420 bytes, 1143 tests / 33 suites, typecheck clean.
Eleven-role RBAC live: /roles matrix, /setrole journalled with read-back (live-verified: role.assign
COMPLETED for a non-root user, refused with no journal row for a permanent root). Canonical fixture
builders with validateUpdate/assertValidUpdate close the T-002 fixture defect class.
Next: Smart Shield persistence (T-006), invite-link encryption decision, then STUDIO/VAULT/SUPPORT.

## 0.8.0 (2026-12-05)

Hash 4fafc800220ffb22, bundle 326,447 bytes, 1180 tests / 34 suites, typecheck clean.
T-022 closed with live evidence: TelegramShieldState persisted ELEVATED for adda group (previous empty,
recovery armed, expiry stamped) and shield.transition COMPLETED in the journal; reset to NORMAL after
verification with previous_level ELEVATED retained. NEXUS STUDIO vertical workflow shipped:
/studio compose -> preview -> confirm -> publish -> journal -> history over TelegramStudioPost.
Next: SUPPORT, VAULT, then INSIGHT/FLOW; invite-link encryption still needs a key decision.

## 0.8.1 (2026-12-05)

Hash b4e336b12b0d35c2, bundle 356,302 bytes, 1254 tests / 35 suites, typecheck clean.
T-024 SUPPORT and T-025 VAULT shipped and live-verified. ROOT CAUSE of the earlier false positive:
the studio/support/vault engines were registered in src/bot.ts, which does not host command
registration; the real entry is src/commands/index.ts. A webhook probe returned ok:true with no
handler running, so "menu responded" was never evidence. Fixed by registering in index.ts and by
requiring a side effect (stored row) as acceptance.
Live evidence: sp:new set state support:new; text created ticket 6b136efcc4941d1424e8bbc1 (OPEN,
1 message); sp:rs -> RESOLVED; sp:cl -> CLOSED with closed_at. st:n set studio:compose; text created
TelegramStudioPost 6b136f07ddb2be465ce4428b DRAFT for -1003911836508 with body NEXUS_STUDIO_TEST_080;
st:d -> FAILED "discarded by author". v:a set vault:add.
Next: INSIGHT and FLOW, then the authorized NEXUS_STUDIO_TEST_080 publish (needs owner confirmation).

## 0.8.2 (2026-12-05)

Hash 711c5f9d344f01b4, bundle 386,688 bytes, 1409 tests / 37 suites, typecheck clean.
T-027 INSIGHT and T-028 FLOW shipped. FLOW live-verified end to end: workflow created DISABLED,
enabled ACTIVE, manual run journalled COMPLETED with run row, emergency stop DISABLED, run_count 1.
Two real defects found and fixed by evidence, not by redeploying guesses:
1. The wizard draft was stored in TelegramUser.state, which is length-limited (64 chars); the JSON
   was truncated, decode failed silently and every step reported "draft expired". Drafts now live in
   a durable TelegramFlowDraft row.
2. An in-memory draft map cannot work at all: each webhook invocation may be a fresh isolate.
Registration audit suite added (tests/engines.test.mjs) so an engine registered outside
src/commands/index.ts, an imported-but-uncalled engine, a command handled by two modules, or a
disconnected middleware now fails the build. Three duplicate /cancel handlers removed.
Next: T-029 STUDIO publish (needs owner confirmation), GATE/RELAY/GUARDIAN completion, invite-link
encryption, AI provider.

INSIGHT live acceptance: /insight now writes a stored observation (TelegramSystemEvent action
insight.open) because a read-only engine has no other durable trace; the row was read back after
deploy, so the handler demonstrably executed rather than merely being acknowledged.

## 0.8.3 (2026-12-05)

Hash 76432de1c2280397, bundle 389,693 bytes, commit a866132, 1442 tests / 38 suites, typecheck clean.
NEW: tests/production-entry.test.mjs drives the real createBot() with the real registry and a
recording fake API. 33 assertions, all passing: 17 commands across twelve engines reach handlers
(/start /help /id /ping /status /insight /support /vault /studio /relay /gate /guard /ai /communities
/owners /roles /flow), four callbacks route, a non-owner /insight is refused and writes no
observation, a real group message fires an ACTIVE workflow with a COMPLETED run and the configured
chat post, a repeated event does not double fire, synthetic chats never fire or DM owners, DISABLED
workflows stay inert. This is the test that would have caught the 0.8.1 registration defect.
CORRECTION: /community was never a registered command; the real one is /communities.
SUPPORT expanded: staff priority buttons, unassign, keyword search over visible tickets only.
Live evidence: ticket 6b13746460620fcd7a7a5593 created NORMAL, assigned (IN_PROGRESS), priority
raised to HIGH and read back, unassigned with priority retained, search state consumed by the text
handler.

### Acceptance matrix (implementation vs production acceptance)
| Engine | Impl | Integration-tested | Live-verified |
| AI | deterministic interpreter only | yes (ai.test) | no real provider (blocked) |
| GUARD | yes | yes (guard, guard-integration) | shield transitions live |
| COMMUNITY | yes | yes (community, groupmanager) | /communities routed |
| RELAY | yes | yes (relay, relay-advanced) | callbacks live; r1 human test blocked |
| GATE | yes | yes (gate) | approval test blocked |
| FLOW | yes | yes (insight-flow, production-entry) | event-driven verified in-harness, manual live |
| STUDIO | yes | yes (shield-studio) | draft live; publish blocked on owner |
| VAULT | yes | yes (support-vault) | /vault live; real file retrieval unverified |
| INSIGHT | yes | yes (insight-flow) | /insight observation live |
| SUPPORT | yes | yes (support-vault, production-entry) | priority/assign/search live |
| COMMAND | yes | yes (rbac, superowners) | /owners /roles routed |
| CORE | yes | yes (nexus, updates) | /start /help /id /ping live |

## 0.9.0 (2026-12-05)

Hash cfaca4a24357520c, bundle 403,465 bytes, commit 34b432e, 1491 tests / 39 suites, typecheck clean.
FLOW completed further and live-verified: templates (Scam watch created DISABLED with keyword
conditions and one action), clone (copy row created), edit trigger (message -> member_joined read
back), add action (support_ticket appended, two actions stored). New action kinds studio_announce
and support_ticket give real cross-engine automation: a community message can open a support ticket
and save a Studio draft, both proven in the production-entry harness. Authorization is now re-checked
at execution time: a workflow whose creator is no longer an administrator is paused and the run is
recorded SKIPPED, proven with a demoted-creator fixture.
AI provider transport implemented and unit-tested: OpenAI, Anthropic, Gemini and Grok request shapes,
typed outcomes (auth, rate_limit, timeout, network, provider_error, bad_request, unsupported),
retryability classification, bounded tokens and timeouts, secret scrubbing of error bodies, and a
refusal to guess an undocumented Base44 endpoint. With no key present the AI engine states plainly
that only the deterministic interpreter is active and prints the exact setup requirement
(one provider key such as OPENAI_API_KEY plus optional AI_MODEL).
STUDIO media was attempted and reverted: its integration assertion failed, so it is not shipped.

## 0.9.5 (2026-12-05)

Hash 78d08750f8ee4a2c, bundle 405,524 bytes, manifest 0a12bcf2c9c7f142, 1503 tests / 39 suites,
typecheck clean, deployed and probed live (/studio, stale media id handled, /ping).

### T-029 root cause (four defects, three of them in the test fixture)
1. Harness gave the permanent owner role STANDARD_USER, so Studio's gate refused capture and the
   handler returned silently. Production owners carry SUPER_OWNER, so the code was not at fault,
   but Studio's gate now also accepts a permanent Super Owner directly, so a stale role row cannot
   lock a protected root out.
2. Harness generated uppercase entity ids; every studio callback regex is [a-z0-9]+ so the publish
   button was unreachable in the fixture only. Fixtures now emit lowercase ids like production.
3. Harness journal stub returned `result`; the real contract returns `value`, so the publish handler
   threw before writing status.
4. REAL defect: the new media draft message emitted an `st:go:` button that no handler owns.
   Replaced with the existing `st:p:` and `st:d:` callbacks.

### New permanent guard
The production-entry suite collects every callback_data emitted by any reply_markup during the run
and dispatches each one, requiring a handler response and no error. 51 callbacks checked, 0 dead.
This is the mechanical answer to "no dead buttons".

### Acceptance matrix (state per engine, evidence-based)
| Engine | Impl | Unit | Integration | Live | Blocked on |
| AI | yes | yes | yes | interpreter only | provider credential |
| GUARD | yes | yes | yes | shield transitions | punitive live test (needs consent) |
| COMMUNITY | yes | yes | yes | /communities routed | clone/topics live test |
| RELAY | yes | yes | yes | callbacks | r1 human message |
| GATE | yes | yes | yes | join-request path | approval live test |
| FLOW | yes | yes | yes | templates/clone/edit/enable/stop | none internal |
| STUDIO | yes | yes | yes (media + text) | text live, media needs a real photo | owner photo + publish confirm |
| VAULT | yes | yes | yes | /vault | real file retrieval |
| INSIGHT | yes | yes | yes | /insight observation | none internal |
| SUPPORT | yes | yes | yes | priority/assign/search | none internal |
| COMMAND | yes | yes | yes | /owners /roles | none internal |
| CORE | yes | yes | yes | /start /help /id /ping | none internal |

No aggregate percentage is asserted here: a per-requirement enumeration with a machine-checked
count does not exist yet, and inventing one would be fabrication. The honest summary is that all
twelve engines have implementation, unit and integration evidence, eight have live evidence, and
four capabilities remain gated on owner action (studio publish, relay r1, gate approval, vault
retrieval) plus AI provider credentials.

## 0.9.8 (2026-12-05) — BASE44 NATIVE AI

Hash 11585f7ed5ce48be, 419,665 bytes, manifest 2703f89ba37f6e5e, 1522 tests / 39 suites, typecheck
clean, deployed.

### Genuine provider acceptance (not mocked)
Private probe function `aiProbe` (gated by the existing webhook secret header, no public AI
endpoint) called `asServiceRole.integrations.Core.InvokeLLM` with `response_json_schema`:
`{"status":"connected","greeting_bn":"নমস্কার, আপনাকে কীভাবে সাহায্য করতে পারি?"}` in 999 ms,
schema_valid true. No external API key exists in this environment and none was needed. The SDK is
imported as `npm:@base44/sdk@0.8.63`, the same specifier the bundle already uses.

### Production path
`/ai <text>` now answers through Base44 Native AI inside the deployed webhook. Live evidence: a
Bengali request produced a stored assistant turn with provider BASE44_NATIVE and latency ~1000 ms.
Provider order is BASE44_NATIVE, then an external key if one is ever configured, then
LOCAL_DETERMINISTIC. The four external adapters are preserved and untouched.

### What the model may and may not do
Every reply stores a user turn and an assistant turn in TelegramAiConversation (user_id, chat_id,
conversation_id, role, provider, latency, outcome). Copilot mode asks for a strict JSON proposal and
the server validates the proposed action against AI_ACTIONS, a fixed allowlist of fourteen real
engine commands. An unknown action is rejected; the model never authorizes itself and never
executes. Input is sanitized (keys, bot tokens, invite links, phone numbers) before it leaves the
process. Prompt injection is tested and changes nothing.

### Honest gap
A bounded state summary (community titles and chat ids) is appended to the system prompt, but the
live model still answered with "use /groups" instead of naming the communities. The injection is
implemented and tested; its effect on answer quality is NOT yet demonstrated, so it is recorded as
PARTIAL rather than complete.

## 0.9.9 (2026-12-05) — NEXUS AI PRO: database-aware answers

Hash e6efaf2221d39541, 435,493 bytes, manifest bcecaaca2d961ae9, 1532 tests / 39 suites, typecheck
clean, deployed.

### P0 root cause
The previous fix injected a community summary into the system prompt. That is unreliable by
construction: a language model may ignore prompt text, and there was no way to prove from storage
whether it had used it. Increasing the prompt was the wrong lever.

### New pipeline (retrieval first, model second)
`src/modules/ai/tools.ts` holds a typed registry of 17 read-only capabilities across ten engines
(communities list/detail/permissions, guard shield/incidents, relay rules/history, gate requests,
flow list/history, studio drafts, vault files, insight summary, support mine, account, system health).
Each declares engine, permission, scope, risk, readOnly, confirmation and a handler bound to the real
repository. Routing is deterministic keyword matching over English, Bengali, Banglish and Arabic, so
prompt injection cannot suppress or redirect retrieval.

The answer is composed from the retrieved fact block. The model may only phrase it. Every number in a
model answer must exist in the facts; otherwise the wording is discarded and the server's facts are
shown alone, with no echo of the invented figure. Facts are always rendered, so a paraphrasing model
cannot hide the real data.

### Live evidence (production, after deploy)
- "আমার কতটি auto forwarding rule আছে?" → engine `AI(relay.rules)`, answer states one rule, the real
  stored count.
- "amar adda group ar security status dekhao" → engine `AI(communities.list,guard.shield)`, answer
  names adda group, its real id -1005771704485 and the stored shield level NORMAL.
- The tool ids are stored in the turn's engine field, so retrieval is provable from the database, not
  inferred from the reply text.

### Also in this build
- support.mine is strictly self-scoped: another user's ticket is never part of an AI answer, even for
  an owner. The owner queue stays in /tickets.
- Six engine buttons in /ai run real tools (communities, security, automation, drafts, analytics,
  support); an unregistered capability is refused by id.
- The harness gained faithful repository doubles (groups, forward routes, forward events, shield,
  gate, system events, build, counters), because inert stubs made retrieval look empty.

## 0.9.10 (2026-12-12) — confirmed Copilot execution + AES-256-GCM invite storage

Hash 821b9cd4ce5db3d9, 454,127 bytes, manifest e5fd062341d82913, 1561 tests / 40 suites, typecheck
clean, deployed.

### Confirmed AI execution (was the missing P0)
New entity TelegramAiProposal stores proposal_id, user, conversation, capability, validated args,
args_hash, risk, state, created_at, expires_at, journal_ref, idempotency_key and result.
src/modules/ai/proposals.ts holds four write capabilities, each mapped to a real service:
relay.create_paused (ForwardRouteRepository, always DISABLED), flow.create_disabled
(FlowRepository, no actions), studio.create_draft (StudioRepository, draft only) and
support.create_ticket (SupportRepository). Nothing here publishes, bans, deletes, restricts or
grants privilege.

Guards proven by tests: identity binding (another user cannot confirm), replay refused after
COMPLETED, expiry enforced with state EXPIRED, tampered args_hash cancels the proposal, cancel works,
and permission is re-checked at execution time so a PREMIUM_USER without studio.publish is refused
with state CANCELLED. Execution goes through deps.journal.run with a stable actionRef and
idempotency key; the result is persisted on the proposal row.

Private /ai access widened to owners plus any role holding ai.use, so Copilot is usable without
granting engine permissions: retrieval stays self-scoped and writes still need their own permission.

### Live evidence and one honest gap
Live copilot request produced a real PENDING proposal row (studio.create_draft, STUDIO). The stored
args show destChatId 0: the model did not know the channel id and the server accepted the value.
Confirmation would refuse it ("destination and body are required"), so no unsafe action is possible,
but the destination should be resolved from the authorized community directory instead of trusting
the model. That resolution is the next fix, not yet done.

### AES-256-GCM invite encryption
src/lib/invite-crypto.ts implements seal/open with Web Crypto AES-256-GCM, a 12-byte random nonce per
record, a 128-bit tag, and additional authenticated data binding each ciphertext to its tenant chat id
and opaque reference. Key comes only from the backend secret INVITE_ENCRYPTION_KEY (base64, exactly 32
bytes) with versioning via INVITE_ENCRYPTION_KEY_VERSION and rotation through
INVITE_ENCRYPTION_KEY_V<n>. No key configured means keyStatus().available is false and GATE keeps its
existing show-once behaviour: nothing is persisted in plaintext. New entity TelegramInviteLink stores
ciphertext, iv, key_version, opaque ref, tenant chat id, creator, approval policy and revocation.

Tests (13, real crypto, no mocks): round trip, ciphertext differs from plaintext, 12-byte IV, version
recorded, tamper detection, tenant-binding failure, record-binding failure, rotation still decrypts,
unknown version refused, missing key unavailable, short key refused.

To activate encrypted storage the owner adds INVITE_ENCRYPTION_KEY through the platform secret form
(32 random bytes, base64). Until then the show-once path stays in force.

### Durable scheduler — status
Not implemented. No durable timer exists in this runtime, and isolate-local timers cannot survive a
webhook invocation, so scheduled forwarding, scheduled publishing, recurring reports and automatic
Night Mode remain disabled and unadvertised. The intended path is a Base44 scheduled workflow that
calls an authenticated job endpoint with a claim-and-journal loop; that is design, not delivered.

## 0.9.12 (2026-12-12) — target resolution, native scheduler, live encryption

Hash 35c72a09656c9820, 464,897 bytes, manifest 018f404cf622ebef, 1581 tests / 40 suites, typecheck
clean, deployed.

### P0 target resolution, root cause and fix
The model was the source of `destChatId`, so a placeholder 0 became a stored target. New
src/modules/ai/targets.ts is the only place a chat id is derived: it scores the caller's own words
against the real directory, requires a single best match, compares status case-insensitively (the
stored rows say "active", not "ACTIVE"), treats 0/empty as a placeholder rather than a claim, refuses
a non-zero id the directory does not know, and returns candidates instead of guessing when two
communities tie. Rule ids go through resolveRule with the same discipline. The resolved id and the
validated arguments are hashed into args_hash, and Confirm revalidates the target and the rule before
executing.

Live proof: the request "prepare a channel post draft for Itz Adda about the December update" stored
`destChatId -1003911836508`, the real channel, although the model supplied 0.

### Confirmed execution, live
Confirming that proposal produced state COMPLETED, journal `ai:pmxkr160bxa89`, a real Studio row with
status DRAFT (never published) at dest -1003911836508. Replaying the same confirmation left the draft
count unchanged. A stale pre-fix proposal with destChatId 0 was cancelled rather than left pending.

### Base44-native scheduler, demonstrated
Entity TelegramScheduledJob, function nexusSchedulerTick (401 without a user, 403 unless admin, then
service role), and workflow "NEXUS Scheduler Tick" (*/5 * * * * Asia/Riyadh) invoking it.
Evidence, with no Telegram traffic involved: job `diag-accept-1` persisted PENDING at 18:18, the
workflow fired at 18:20:01 UTC, the job was claimed (claim ref recorded, attempts 1) and COMPLETED at
18:20:02 with a result row. The 18:25 tick did not re-run it. A `studio.publish` job became PAUSED
with the reason recorded, and a job dated ten minutes ahead stayed PENDING. Consequential job types
are refused by design because the claim is write-then-read-back, not compare-and-set.

### Invite encryption active
INVITE_ENCRYPTION_KEY is configured through the platform secret store (the sandbox .env does not
reach the runtime; a probe proved that, so the secret form was used). `/ping` for an owner now runs a
real self-test and records it durably: `encryption active (key v1) · round trip passed`, with the
wrong-tenant decrypt rejected. The key is never printed.

### New this build
- `relay.pause` write capability with server-side rule resolution.
- CAPABILITY_MATRIX.md rewritten with per-requirement evidence and the four external prerequisites.
