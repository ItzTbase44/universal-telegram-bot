# Limitations

Everything here is a known, accepted limit. None of it is hidden behind a passing status.

## Never tested against Telegram

No group has ever received a welcome, a filter action, or a moderation action from this
source. Every test drives a fake Telegram API. **Phase 1 live group delivery remains
pending** and is not counted as passed.

## Deployment

The bundle is roughly 80 KB and growing. Build 0.4.0 was deployed by pasting ~34 KB in
chunks into `deploy_backend_function`. That path will not carry a 1.0.0 bundle. A
supported modular deployment strategy must be chosen before release; none is implemented
and none is claimed.

## Platform

- No unique constraint, no transactions, no native background job runner.
- Conditional bulk update is atomic but capped at 25 calls per 60 seconds per caller.
- Reads are capped at about 70 per minute per caller, which bounds throughput.
- Exactly-once processing is not claimed. Crash recovery is at-least-once.
- No 24/7 guarantee and no unlimited capacity.

## Features

- **Scheduling:** no unattended scheduler exists. A scheduled message needs either a
  manual trigger or a Base44 workflow, and that distinction will be stated wherever it
  applies. No fake 24/7 scheduler.
- **Channels:** channel post updates may need `allowed_updates` changes, which are
  forbidden without separate approval. Will be reported as a blocker, not worked around.
- **Forwarding:** protected content cannot be forwarded and will be reported as
  unsupported rather than retried silently.
- **URLs:** no network lookup, so shorteners are judged by their own host.
- **Moderation:** unmute restores a permissive set, not a member's previous custom
  permissions. Expiry recovery has no scheduled sweep.
- **Appeals:** accepting an appeal does not lift the restriction; an administrator must
  still run the unmute or unban.
- **Welcome:** plain text templates only.

- **Group statistics** cap at 200 rows per source and mark the result unverified when
  truncated. Message volume is not reported at all, because no reliable source exists.
- **Language** covers the Phase 6 screens only. Other commands are English.

- **Channel post monitoring does not work in production.** `channel_post` and
  `edited_channel_post` are absent from `allowed_updates`, and changing that is forbidden
  without separate approval. The handlers exist and are tested with mock updates; no live
  channel post has ever been observed.
- **Channels** have no unique constraint, so duplicate registration prevention is a read
  before write. A race could create two rows; reads resolve them the same way.

- **Forwarding from a channel source does not work**: `channel_post` is not delivered.
- **Albums are not forwarded as albums.** Each item is copied separately.
- **Exactly-once forwarding is not claimed.** Dedupe is a read before write with no unique
  constraint; an uncertain delivery is left uncertain rather than retried.
- **Forward rate limiting is per isolate**, not global.

## Caches

Configuration caches have no cross-isolate invalidation. A stale entry can cause a late
or missed detection, never an action: every destructive path re-reads.

## Throughput ceiling (measured 2026-12-03)

`entity_list` is capped at **70 requests per 60 seconds per app**, and the durable update
claim spends one list per update. That puts the ceiling at roughly **70 updates per minute**
for the whole bot, no matter how many groups it serves. Bursts beyond it are refused with
`503 claim_store_unavailable` and Telegram retries them later; nothing is half-processed.

Measured on build 0.5.1: 40 concurrent updates in a cold chat were all claimed (0 refusals),
and a sequential run claimed 52 before the first refusal. On 0.5.0 the same 40-update burst
refused 2, and a 30-update burst refused 2.

What is already removed from the per-update cost: the second claim list, every group
configuration read after the first per chat per five minutes, concurrent duplicate reads
during a raid, and menu statistics reads for 45 seconds at a time.

The remaining one list per update cannot be removed on this platform: entities have no
unique constraint, client-supplied record ids are ignored, and the only conditional bulk
primitive is capped at 25 calls per minute. Anything that claimed without a read would have
to trust process memory, which would break the at-most-once guarantee across instances.

## What the update claim actually guarantees (verified 2026-12-03)

The claim is **at-most-once processing, not exactly-once action execution**. Concretely:

- Two simultaneous deliveries of one update id insert two rows and then read; both reads
  see both rows and the deterministic order picks one winner, so only one handler runs.
  This was exercised with concurrent deliveries against the live function.
- A duplicate of a finished update is refused with `already_terminal` before any handler
  runs. A duplicate of an in-flight update loses to the fresher row.
- Create-first costs one extra row per duplicate delivery. The retention job removes them.
- If a worker dies after claiming and before finishing, the row stays `processing` until
  its 120 second lease looks stale; a later delivery of the same update then claims
  afresh and runs the handler again. **Processing is therefore at-least-once across a
  crash**, and an action already performed by the dead worker can be performed twice.
- No external action is retried by the bot itself. Nothing replays a Telegram call after
  a failure, and an uncertain delivery is recorded as `failed` rather than re-attempted,
  because a second attempt is indistinguishable from a duplicate to the receiving chat.
- Actions that carry an idempotency key (moderation events) keep it, so the same logical
  action recorded twice is visible as such in the audit trail rather than silently
  doubling a counter.
- The guarantee is per update id. It is not a distributed lock, and it does not make a
  sequence of actions atomic.

## Phase 2 status (2026-12-03, build 0.6.2)

Implemented and verified in production: group registration, community directory, panel,
Permission Doctor, favorites, search, `/config`, `/permissions`, `/dna` (snapshots,
history, compare, restore, export, validated import), bounded concurrency, handler
deadlines, per-instance counters, durable rate-limit incidents.

Not implemented, and not shown as working buttons anywhere:

- Smart Clone between communities.
- Guided community templates with activation preview.
- Forum topic management (the test group does not grant Manage topics).
- Interactive compare/rollback buttons; these are text actions in `/dna`.
- An action journal with an Uncertain state. Today a crash after a Telegram action can
  repeat that action, and nothing replays automatically.
- Channel registration is implemented (`/addchannel <id|@username>` verifies Telegram
  administrator rights before writing) but has not been verified live yet.

Concurrency limits are per instance. They are not a distributed queue and they do not
raise the database ceiling.

## Channel verification (2026-12-03, build 0.6.3)

Verified live against the channel "Itz Adda" (-1003911836508): the bot is an
administrator with post, edit, delete, invite and restrict rights; the channel creator is
user 9052925280, and 8435391488 is not a member of that channel, so only the creator can
pass a channel administrator check there. Registration wrote one row with
permissions_ok true and member_count 2. Directory, panel, Permission Doctor, name search
and the favourite were exercised; a non-member pressing the panel is refused and the
refusal is audited.

Still not implemented: Smart Clone, guided templates with activation preview, forum topic
management, interactive compare and rollback buttons, and an action journal with an
Uncertain state. None of them appear as working controls.

## Action journal (2026-12-03, build 0.6.6)

Implemented: durable records with seven states, intent written before the side effect,
UNCERTAIN classification for timeouts and network failures, refusal to replay a completed,
executing or uncertain action, and an owner interface that records a decision without
re-sending anything to Telegram.

Not guaranteed: exactly-once execution. Base44 has no unique constraint and no transaction
spanning Telegram and the database, so the duplicate check is a read followed by a write.
Two workers racing on the same intent can both pass that check. The window is small and it
is documented rather than claimed away.

Journaled today: template application, DNA rollback, topic create/edit/delete. Not yet
journaled: moderation actions (mute, ban, kick), channel posts, forwarding delivery and
broadcasts. Those still rely on their own duplicate protection, which is weaker.

## DNA rollback: the bug and what remains (build 0.6.9)

Root cause, found by tracing rather than guessing. `patchConfig` merged the incoming patch
into the camelCase `GroupConfig` and then handed that object to `toGroupConfig`, which reads
snake_case columns. Every column the patch did not touch came back as its default, so the
returned and cached config had `chatId: 0` and an empty title, and the DNA snapshot written on
every configuration change was stored against chat id 0. `history()` therefore found no
versions for a real chat and rollback stopped at `resolve` before any write. The preview looked
correct only because it compared live settings against a snapshot it had already failed to
find. A second defect sat on top: snapshots were numbered from their own counter, so a
community at version 9 had a snapshot labelled version 1.

Both are fixed and verified live on adda group: `/setlang en` moved the community to v10 and
stored snapshot 10; the button rollback to snapshot 9 restored Bengali and produced v11,
snapshot 11, a `dna.rollback COMPLETED` journal row and an audit event; `/dna restore 10`
returned the group to English as v12 with the same evidence.

Not repaired: six snapshot rows written before 0.6.8 carry chat id 0 and cannot be attributed
to a community. They are unreachable by any query the bot makes and were left in place rather
than deleted. Configuration history before build 0.6.9 is therefore incomplete.

## Action journal coverage (build 0.6.9)

Journaled: template application, DNA rollback, forum topic create/edit/delete, and the
moderation executor (delete, mute, unmute, ban, kick, unban). A moderation timeout is now
recorded UNCERTAIN and is not retried automatically; a confirmed rejection stays FAILED.

Live-verified journaled operations: template apply, DNA rollback. Moderation journaling is
covered by unit tests and by the shared journal suite, but has not been exercised against a
real member, because there is no authorised subject to moderate.

Not yet journaled: channel publishing and editing, auto forwarding and content copying,
broadcasts, scheduled publishing, join request approval and rejection, community lockdown,
Smart Clone application, and future AI actions. Those paths keep their existing duplicate
protection, which is weaker than the journal.

Exactly-once is still not claimed anywhere. There is no unique constraint, so the duplicate
check is a read followed by a write and two isolates can both pass it.

## Configuration integrity audit (build 0.6.10)

Every DNA field is now exercised twice in `tests/config-integrity.test.mjs`: once as a full
record -> config -> record round trip, and once as a single-field patch that asserts the field
changed, no other DNA field moved, the community id and title survived, and the version
incremented. Group, channel and user mappings are all covered.

Channel patching was audited separately and was already correct: `ChannelRepository.patchConfig`
writes the patch and then re-reads the row, so it cannot return a merged object built from the
wrong key style. The defect was specific to the group mapper. This is recorded because the two
repositories look similar and the difference is easy to lose.

Known mapping limits that remain:
- `toGroupConfig` treats a missing `dry_run` as true and a missing `enforcement_enabled` as
  false, so a partially written record fails closed. `filter_mode` falls back to `dry`, which
  detects and logs but never acts.
- An empty record yields `chatId: 0`. Nothing writes such a record any more, and both
  `history()` and `latest()` now reject rows whose chat id is not the requested community, but
  the zero value itself is still representable.
- User settings are mapped by `mapUser`, which is read-mostly; there is no partial user patch
  path to protect.

## Corrupted snapshot recovery (build 0.6.10)

Six snapshot rows written before build 0.6.8 carry chat id 0. Their `changed_by`, timestamps
and configuration bodies are intact, but nothing in the stored data proves which community
wrote them: the chat id was the only ownership field and it is the field that was lost. They
were therefore quarantined rather than repaired.

Quarantine is idempotent and audited: `/reliability` -> "Quarantine orphan snapshots" marks each
row `quarantined:orphan_chat_id_0` and writes a `snapshot.quarantine` audit event. Verified live:
the first press reported "quarantined 6, already 0, total 6", the second "quarantined 0, already
6, total 6", and all ten snapshot rows were still present afterwards (six quarantined orphans,
four owned by adda group at versions 9 to 12). No record was deleted, no record was reassigned
to a community, and no quarantined row can appear as a rollback target.

Recovery by proof is still impossible for these six rows. If the original community can ever be
established from an independent source, they can be reassigned deliberately; guessing was
refused.

## Action journal coverage (build 0.6.10)

Journaled and live-verified: template application, DNA rollback (button and text command),
configuration quarantine, forum topic create/edit/delete (journaled, not live-verified because
the test group has no Topics enabled), moderation executor (journaled, not live-verified), and
auto forwarding copies (journaled, not live-verified because no forward route is configured).

Not journaled, and the reason is that the feature does not exist yet: broadcasts, channel
publishing and post editing, scheduled publishing, join request approval and rejection,
community lockdown and unlock, invite link creation and revocation, permission changes, Smart
Clone application. These are unbuilt modules, not unjournaled ones. When they are built they
must go through `deps.journal` from the first commit.

Exactly-once is still not claimed. There is no unique constraint in the store, so duplicate
protection is a read followed by a write and two isolates can both pass it.

## Release reproducibility (build 0.7.0)

The Base44 function GET endpoint returns an entry but not its source, so it is not a backup and
is not described as one. A deployment is reproduced from git plus `dist/manifest.json`, which
records the version, source hash, bundle bytes, SHA-256, git commit at build time, timestamp and
the rollback procedure. Rollback is: check out the recorded commit, run `node build.mjs`, compare
`bundleSha256`, then POST the bundle to `/coding/redeploy-function/telegramWebhook`. This has
been exercised by rebuilding the current tree, but a full restore of an older commit into
production has not been performed, because doing so would replace working functionality.

## NEXUS GUARD status (build 0.7.0)

Implemented and unit tested, not wired and not enabled: anti-raid join-rate assessment, Smart
Shield levels with bounded action sets, captcha session state machine, night-mode window.
No incoming event reaches this code yet, so no enforcement can happen from it. It must be wired
through the action journal before anything acts, and automatic enforcement stays off by default.

Anti-raid currently has no source of join timestamps in production: the bot receives
`chat_member` updates but does not persist a join history, so a live raid assessment would have
nothing to measure until that storage exists.

## Event intelligence cost (build 0.7.1)

Every incoming update passes the guard middleware, which returns immediately unless the update
carries `chat_member` or `my_chat_member`. A membership event costs one configuration read for
the security mode, one evidence write, and one bounded evidence read for the raid window: three
database operations, against a budget of roughly 70 `entity_list` calls per minute. An ordinary
message costs none of these.

The evidence store reuses the existing system-event trail rather than a new entity, so there is
no migration and no new read endpoint, but it also means evidence shares that entity's retention
(180 days) and its query cost. One read per assessment is bounded to 50 rows and trimmed locally,
so cost does not grow with history; it does not aggregate in the database, so a very busy
community samples rather than counts exhaustively.

## Membership evidence honesty (build 0.7.1)

`empty` means no joins have been observed since evidence recording began. It is not a statement
that the community is safe, and the guard screen says so. `unavailable` disables the assessment
instead of being read as safety. Because the store is populated from observed transitions, a
community that was raided before this build has no history of it.

## GUARD capability status (build 0.7.1)

Operational: membership transition recording, join-rate assessment, raid incidents, owner
notifications, per-community security mode, `/guard` overview and incident history.

Not operational, and labelled as such in the interface: captcha restriction (needs a consenting
test account and a journaled restriction path), night-mode scheduling (no durable scheduler on
this platform), automatic enforcement (nothing calls the enforcement path; selecting
ENFORCEMENT stores a preference but cannot act), Smart Shield transitions persisted over time
(the level is computed per request, not stored as history).

Incidents are recorded as evidence, not as actions, so they are not written to the action
journal. Anything that changes a member's state must be journaled, and no such action exists yet.

## Still unimplemented (build 0.7.1)

NEXUS RELAY interface and delivery engine beyond the existing copy path, NEXUS GATE join-request
processing, invite link management, durable scheduler, broadcast, channel publishing, lockdown.
`chat_join_request` is normalized but will never arrive until `allowed_updates` includes it,
which requires explicit owner approval.

## Webhook update subscription (build 0.7.2)

`allowed_updates` is now `message`, `callback_query`, `my_chat_member`, `chat_member`,
`chat_join_request`, set with the same URL and secret and `drop_pending_updates: false`, then
verified with getWebhookInfo. `chat_join_request` was added with explicit owner approval.
`edited_message`, `channel_post` and `edited_channel_post` remain absent, so edited messages and
channel posts are still not delivered; adding them needs separate approval.

## NEXUS GATE limits (build 0.7.2)

The bot can only show join requests it actually observed. Telegram does not expose pending
request history, so a request made before this build, or while the bot was down, is invisible.
A stored request is evidence, never proof: another administrator may have decided it already,
and a decision is therefore re-verified by Telegram itself. Live proof of the failure path:
approving a user with no request produced `gate.approve` FAILED with `HIDE_REQUESTER_MISSING`,
which is a definite refusal and was not retried.

Invite links are shown once to the administrator who created them and are never stored, because
a stored invite link is a stored credential. The consequence is honest and inconvenient: the bot
cannot revoke a link it created earlier, since revocation needs the link string. Revocation is
not offered in the interface rather than offered and broken.

Automatic approval defaults to manual review. The automatic path exists and is journaled, but no
community has it enabled, so no automatic approval has ever run in production. Approval
scheduling needs the durable scheduler that this platform does not provide.

## Synthetic test isolation (build 0.7.2)

The reserved id range -1009999999000..-1009999999999 is TEST context. Test incidents are still
recorded, but they no longer notify owners, and test chats are excluded from production counts.
The eleven probe records already in the system-event trail from build 0.7.1 are retained and
identifiable by chat id; they are excluded from statistics rather than deleted. No deletion of
historical records has happened and none will happen without explicit approval.

## Scheduler (build 0.7.2, unchanged decision)

There is no durable scheduler on this platform, so nothing is scheduled: no night-mode lock or
unlock, no scheduled forwarding, no recurring reports, no NEXUS FLOW automation. Timers inside
the function are per-request and cannot survive it, and using incoming updates as a clock would
be fake scheduling. Telegram-native expiry is used where it genuinely exists (invite link expiry,
join request staleness). A backend-only architecture proposal for a real queue is the next step;
no infrastructure has been purchased or provisioned.

## RELAY status (build 0.7.3)

The control center is live: a four-step rule wizard (source, destination, mode, caption), activation,
pause, delete with confirmation, delivery history, failed and uncertain views, and a journalled synthetic
test forward. Rules are created paused and only between communities the operator administers, with a live
`getChatMember` check on both ends and a `can_post_messages` check for the bot at the destination.

Live evidence: rule r1 (adda group to Itz Adda channel) was created paused, activated, test-delivered and
paused again, with four COMPLETED journal rows. The first attempt, made as owner 8435391488, was refused
because that account has left the destination channel; the run was repeated as owner 9052925280, who is
creator in both. That refusal is the intended behaviour, not a fault.

Not implemented, and not claimed: media albums (no durable buffering), delayed or scheduled forwarding (no
durable scheduler), per-rule delivery limits, inline buttons on forwarded posts, topic destinations, and
end-to-end forwarding of a real member message (needs one human message in the source group; bot-authored
messages are not treated as community content). Forward mode cannot rewrite captions because Telegram does
not allow it.

## RELAY advanced filters (build 0.7.4)

Link blocking, forwarded-message blocking, per-rule delivery limits and cross-rule loop detection
are evaluated in `src/lib/relay-rules.ts` and applied before every delivery attempt. They are
**not yet configurable from the /relay interface**: the values live on the route record
(`block_links`, `block_forwarded`, `delivery_limit`) and there is no toggle button, because a
button without a handler would violate the no-dead-controls rule. Until a toggle exists, changing
them means editing the rule record.

Still not implemented in RELAY: media album grouping (needs a buffer, which needs durable
execution), delayed and scheduled forwarding, edit synchronisation of destination messages,
forum topic destinations, inline URL buttons on forwarded posts. Edited messages never produce a
duplicate post: delivery runs only on `message` and `channel_post`, never on edited variants.

## NEXUS AI (build 0.7.4)

The AI engine is a deterministic interpreter, not a language model. It recognises nine intents,
captures chat ids as data, refuses prompt-injection phrasing, and passes every proposal through
one policy gate. No provider credential is configured, so no provider is contacted; the panel says
"none configured" rather than implying otherwise. Assistant and copilot modes work locally.
Shadow mode is not wired to events, and autopilot is refused by policy. Nothing is executed by
interpretation alone.

## Invite link manager (build 0.7.4)

Still blocked. Persisting invite URLs requires authenticated encryption with a managed key, and
no dedicated key material exists for this app yet. Rather than store plaintext links, the bot
keeps showing a link once to its creator and does not retain it, so revocation remains
unavailable.

## Super owner system (build 0.7.5)

Root ids come from `TELEGRAM_OWNER_IDS` and are immutable from inside the bot: no command can
remove, suspend, demote or revoke a permanent owner, including from the other owner. Changing the
roots requires editing deployment secrets and redeploying, which is the secured recovery path.
Phone numbers are not stored anywhere; the roster shows ids only.

`owner.delegate` on a user who has never started the bot is recorded as UNCERTAIN because the
journal's classifier defaults unknown errors to UNCERTAIN. It is really a definite refusal. This is
conservative (it blocks a retry) but the label is wrong and will be corrected.

Premium grants (`/grantpremium`, `/revokepremium`) write the plan but are not yet journalled.
Delegation and revocation are.

The granular eleven-role matrix (SECURITY_ADMIN, AUTOMATION_ADMIN, CONTENT_ADMIN, SUPPORT_ADMIN,
COMMUNITY_ADMIN, PREMIUM_USER, STANDARD_USER, SUSPENDED_USER) is not implemented. Only
SUPER_OWNER, GLOBAL_OWNER, REGISTERED_USER and RESTRICTED_USER exist.

## Open defect: T-002 entitlement journal (build 0.7.6)

/grantpremium and /revokepremium reach the handler and answer, but no entitlement journal row is
written and the stored plan does not change, even for an existing user. Evidence gathered:
no denial audit row (so the owner gate passed), no system event from the degraded or reconciled
paths (so writeEntitlement is never entered or exits before the journal), and no
entitlement.grant row of any state. The handler now reads the plan back and refuses to claim
success when the stored plan did not change, so the bot cannot report a false grant.

Next diagnostic step: log the protectRoot verdict and the journal store return value for one
call, then fix the branch that swallows the write. T-002 stays open.

## T-002 investigation, build 0.7.7 (evidence, unresolved)

Local reproduction passes: tests/owner-premium.test.mjs drives the real command handler with mocked
deps and shows the journal intent, the stored plan and the correct refusal for a root target.
Production differs. Established by controlled probe:
- /owners is reachable: a non-owner invocation writes a denied:/owners audit row.
- /grantpremium is not observably reachable: a non-owner invocation writes no denied:/grantpremium row.
- No entitlement.grant / entitlement.revoke row appears in any state, and no system event appears
  for probes that were added directly inside the handlers.

Conclusion: the missing telemetry makes "no event" inconclusive, because the system-event sink
swallows write failures (it logs a warning only). The sink must surface failures before this defect
can be closed. Two candidate causes remain: the grant handler is not registered in the live bundle,
or the journal store rejects the intent and the failure is discarded.

Next step (single pass, no speculative deploys): make the system-event sink and the journal store
return their failure reason, then run one probe and read the result. Added defensively in 0.7.7:
permanentRoots() unions the deployment secret with the permanent pair, so a missing env value can
never strip root authority; covered by unit tests.

## T-002 root cause (closed, build 0.7.8)

The premium commands were never broken in production. grammY matches `bot.command()` through
the `bot_command` message entity; the diagnostic probes I sent omitted `entities`, so every
command probe was silently unmatched and I read that as a handler failure. Proof: adding a
valid entity made `/grantpremium` reach its handler, write `entitlement.grant` COMPLETED and
change the stored plan. Test fixtures must always include command entities.

One real defect was found and fixed on the way: an entitlement write that returned false was
journalled COMPLETED. It now throws a definite failure, so the journal records FAILED.
