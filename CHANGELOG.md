## 0.9.5

- T-029 REPAIRED. Root cause of the earlier failure was three separate fixture defects, not the
  media code: the harness gave the permanent owner a STANDARD_USER role so Studio's gate refused
  capture, it generated uppercase entity ids that no [a-z0-9]+ callback regex can match, and its
  journal stub returned `result` where the real contract returns `value`. A fourth real defect was
  found by the same test: the media draft message emitted an `st:go:` button that no handler owns.
  Media posts now cover photo, video, document, audio and animation through sendPhoto/sendVideo/
  sendDocument/sendAudio/sendAnimation with the caption carried through, drafts store only the
  Telegram file_id, the largest photo size is kept, and the post is marked PUBLISHED with its
  message id only after a successful send.
- Studio authorization now treats a permanent Super Owner as authorized even when their stored role
  row is missing or stale, so protected ownership never depends on a database read succeeding.
- NEW regression guard: the production-entry suite sweeps every callback_data emitted by any
  reply_markup during the run and requires each one to be handled without an error. 51 callbacks
  checked, 0 dead.

## 0.8.3

- Production-entry integration test (tests/production-entry.test.mjs): builds the real bot through
  createBot() with the real command registry and a recording fake Telegram API, then feeds real
  Update objects through bot.handleUpdate(). It asserts that 17 commands spanning all twelve engines
  reach a handler, that vault/support/studio/flow callbacks route, that a non-owner /insight is
  refused without writing an observation, that a real group message fires an ACTIVE workflow and
  records a COMPLETED run plus the configured chat message, that a repeated event does not double
  fire, that synthetic fixture chats never fire or DM owners, and that DISABLED workflows stay inert.
  grammy stays external in that bundle so Node resolves the real package.
- NEXUS SUPPORT expansion: staff priority buttons (HIGH/NORMAL/LOW), unassign, and keyword search
  over the caller's visible tickets (staff search the queue, users their own). Priority and
  unassignment write and then read back before reporting success.
- Root-cause note: the earlier "/community" routing assumption was wrong; the registered command is
  /communities. The audit now checks the real registry rather than a guessed name.

## 0.8.2

- T-027 NEXUS INSIGHT: /insight with range selection (today, 7 days, 30 days, all), overview,
  security, moderation, delivery, people and journal sections, and a CSV export sent as a document.
  Every figure is counted from stored rows; a capped listing prints "N+" and an unreadable source
  prints "unavailable" instead of a fabricated zero. Counts are one capped page per entity to stay
  inside the shared request budget.
- T-028 NEXUS FLOW: /flow inside a community with a guided create wizard (name, trigger, optional
  keywords, action), preview, save-as-disabled, enable, pause, delete with confirmation, manual run,
  run history and emergency stop. New entities TelegramFlowWorkflow and TelegramFlowRun. The event
  bridge in src/middleware/flow-events.ts turns normalized updates into triggers after handlers run,
  skips synthetic fixture chats, journals every execution, records the run, and fails closed when the
  dedupe store cannot be read.
- Registration audit suite (tests/engines.test.mjs) now fails if any engine is registered outside
  src/commands/index.ts, if an engine export is imported but never invoked, if a command is handled
  by two modules, or if middleware is disconnected. This makes the 0.8.1 defect class impossible to
  ship silently.
- Removed three duplicate /cancel handlers; the central handler in nexus.ts owns state clearing.

## 0.8.1

- T-024 NEXUS SUPPORT complete: /support opens tickets (subject + description), user and admin
  replies, assign to self, resolve, reopen, close, my-tickets list, support queue, and an owner
  /tickets summary. Statuses are OPEN / IN_PROGRESS / WAITING_FOR_USER / RESOLVED / CLOSED with
  illegal transitions refused; every status write is read back before it is reported. Ticket
  threads are bounded to the newest 40 messages and visible only to the author or support.manage.
- T-025 NEXUS VAULT complete: /vault stores Telegram file references per chat (images, videos,
  documents, audio), duplicate detection by file_unique_id, search by name or tag, category
  browsing, rename, tag and move, authorized retrieval with an honest failure message when
  Telegram refuses an expired reference, and confirmed soft deletion. Tenant isolation is by chat.
- New command surfaces: /support, /vault, /tickets. Support ticket status enum aligned to the
  approved five states.

## 0.8.0

- T-022 Smart Shield persistence: new TelegramShieldState entity, one row per community, holding
  level, previous level, evidence, incident reference, actor, policy, since, expiry and recovery
  status. Expiry is computed on read, so an expired shield reads NORMAL with its expiry recorded
  rather than pretending it was never raised. /guard now shows the stored shield and offers a
  shield console; every transition is journalled (shield.transition) with a read-back check.
- NEXUS STUDIO first vertical workflow: /studio compose, preview, confirm, publish, journal
  (studio.publish), history. Drafts persist in TelegramStudioPost before any Telegram call, so an
  uncertain publish is recorded as UNCERTAIN and never retried automatically. Discard is explicit.
- New entities: TelegramShieldState, TelegramStudioPost (both additive).

## 0.7.9

- Eleven-role RBAC (src/lib/rbac.ts): SUPER_OWNER, GLOBAL_OWNER, GLOBAL_ADMIN, SECURITY_ADMIN,
  AUTOMATION_ADMIN, CONTENT_ADMIN, SUPPORT_ADMIN, COMMUNITY_ADMIN, PREMIUM_USER, STANDARD_USER,
  SUSPENDED_USER; per-role permission matrix; rank-based escalation guard; suspension blocks all.
- Legacy role names migrate on read (REGISTERED_USER to STANDARD_USER, RESTRICTED_USER to SUSPENDED_USER);
  the allowlist now reconciles to SUPER_OWNER instead of GLOBAL_OWNER.
- /roles shows the real matrix; /setrole assigns a role through the journal with a read-back check,
  refuses to re-role a permanent root, and refuses to assign above the actor's own rank.
- Canonical Telegram fixture builders (src/lib/fixtures.ts) with validateUpdate/assertValidUpdate, so a
  command fixture without a bot_command entity is reported as fixture-invalid instead of a bot defect.

## 0.7.8

- T-002 closed. Root cause was the diagnostic fixture, not the bot: grammY matches
  bot.command() through the bot_command message entity, and the probe messages omitted it, so
  every command probe was silently unmatched. With a valid entity, /grantpremium reaches its
  handler and writes a COMPLETED entitlement.grant row.
- Acceptance gates now pass: grant, duplicate refusal, revoke, root revocation refused with no
  journal row, unknown target leaves no entitlement.
- Real defect fixed: an entitlement write that returned false was recorded COMPLETED. It now
  throws a definite failure, so the journal records FAILED.

## 0.7.6

- T-001: a refusal decided before any external call is recorded FAILED, not UNCERTAIN (explicit definite flag plus known refusal phrases); timeouts and unknown outcomes stay UNCERTAIN.
- T-002: /grantpremium and /revokepremium now run through the journal with duplicate refusal; root entitlements still cannot be revoked.
- T-005: per-rule settings screen in /relay with live link-block, forwarded-block and delivery-limit controls, plus /relay kw for keyword lists; every change journalled.

## 0.7.5

- Permanent dual super owner system: two root identities from deployment secrets, equal authority, lifetime premium entitlements, immutable from inside the bot.
- /owners, /addowner, /removeowner, /premium, /grantpremium, /revokepremium, /roles; delegation and revocation journalled.
- Platform roles gained SUPER_OWNER and plans gained LIFETIME_PREMIUM (additive); granular engine role matrix still not implemented.

## 0.7.4 (notes)

- RELAY advanced filters are evaluated in delivery but have no UI toggles yet; see LIMITATIONS.
- Real member-message forwarding test prepared: rule r1 restricted to the marker NEXUS_RELAY_TEST_074 and left paused pending owner authorisation.

## 0.7.4

- Advanced RELAY filters wired into delivery: link blocking, forwarded-message blocking, per-rule delivery limit, loop detection between rules, caption wrappers (copy mode only).
- NEXUS AI foundation: deterministic intent interpreter, one policy gate for every proposal, provider registry that reports honestly when no credential exists, secret redaction, prompt-injection refusal.
- /ai panel and /ai <request> interpretation; nothing is ever executed by interpretation.

## 0.7.3

- RELAY control center: 4-step rule wizard, activation/pause/delete, delivery history, failed and uncertain views, journalled synthetic test forward.
- Forward routes gained delivery mode (copy or forward) and caption prefix/suffix; forward mode documented as unable to rewrite captions.
- Webhook now also receives edited_message, channel_post and edited_channel_post (approved). Delivery still only reacts to new messages, so edits cannot duplicate a post.

# Changelog

## 0.6.4 — 2026-12-03 (Smart Clone, discovery audit)

- Smart Clone: `/dna clone <source id>` previews the difference between two registered
  communities and applies it only with `confirm`. The requester must administer both
  sides; only whitelisted settings move, so no member, message or credential is copied.
- Discovery now writes its audit rows. They were being dropped because the event writer
  requires an explicit kind, which the shared helper did not supply.

## 0.6.3 — 2026-12-03 (Phase 2: channels verified, discovery, Arabic)

- Channel registration verified live: /addchannel resolved the channel through Telegram,
  read both memberships and wrote the row only because the bot is an administrator.
- Automatic discovery: my_chat_member now registers a channel or group the moment the bot
  is promoted, and disconnects it when administrator status is lost. No id to type, and
  the person who added the bot gets a private panel button.
- Arabic is a real group language now. /setlang ar was rejected before, which is why the
  Arabic screens appeared only in the community views. The group screens have an Arabic
  table, and unknown keys still fall back to English.
- Refusal replies can no longer fail an update when the sender's chat is unreachable.
- DNA snapshots confirmed on real changes: three snapshots and three version increments
  from three real settings changes.
- 643 tests across 17 suites.

## 0.6.2 — 2026-12-03 (Phase 2: DNA, bounded execution, timeouts)

- Added `/dna`: Community DNA snapshots, history, comparison, restore, export and
  validated import. Every configuration change now writes one whitelisted snapshot, so
  history is real rather than reconstructed. Restore writes settings only and says so.
- Bounded execution: eight concurrent handlers per instance with a four second queue
  window, and a twenty-five second handler deadline. A refused or timed-out handler is
  recorded as failed and never retried, because a timed-out handler may already have acted.
- 623 tests across 16 suites; new suites for the limiter and for DNA.

## 0.6.1 — 2026-12-03 (Phase 2 live verification and hardening)

Live verification against a real supergroup exposed one real bug and fixed it: Telegram
omits `can_send_messages` for administrators, so the doctor reported a false "cannot send"
for every correctly promoted bot. Administrators and creators now count as able to post,
and only a genuine restriction reports the gap.

- Registration stores the member count from `getChatMemberCount`; the community panel
  shows a live count and falls back to the stored one, never to a guess.
- `/health` now reports community totals (active, disconnected, missing permissions) and
  this instance's counters, labelled as per-instance so they are not read as history.
- A refused claim writes a durable rate-limit incident to `TelegramSystemEvent` on a best
  effort basis, alongside the throttled owner alert.
- LIMITATIONS.md now states the claim mechanism's exact guarantee: at-most-once
  processing, not exactly-once actions, with the crash window described.
- 585 tests across 14 suites.

## 0.6.0 — 2026-12-03 (NEXUS Phase 2: community engine)

- Added NEXUS COMMUNITY: `/communities` directory with kind filters, five-per-page
  pagination, favorites, search by name and a "requiring attention" view.
- Added the community panel and Permission Doctor, both gated by a live Telegram
  `getChatMember` check of the pressing user. A stored access record never opens a
  screen on its own, and an owner is not exempt from Telegram's own rules.
- Added `TelegramCommunityFavorite` and `TelegramCommunityConfigVersion` entities.
  Access records reuse `TelegramAdminRole`; audit events reuse `TelegramSystemEvent`.
- Added `/config` (context aware) and `/permissions`. `/groups`, `/channels`, `/rules`
  and `/welcome` keep their existing owner and group-admin behaviour unchanged.
- Added per-isolate request counters on the health endpoint and a rate-limit overload
  alert to every configured owner, throttled to one per ten minutes.
- English, Bengali and Arabic labels for the new screens.
- 64 new tests; 582 total across 14 suites.

## 0.5.1 — 2026-12-03 (Phase 2 priority 0: throughput)

Measured first, then changed. A burst of group updates on 0.5.0 refused 2 of 30 and hit
`entity_list` at 70 requests per 60 seconds, because each update spent two lists to claim
itself and every concurrent miss in a chat spent another on the group configuration.

- Claim store is create-first: one `entity_list` per update instead of two. The bulk
  compare-and-set path is gone, which also frees the 25-per-minute bulk budget entirely.
- Group configuration reads are single-flight: 25 concurrent misses now cost one read.
- Menu numbers are cached for 45 seconds per isolate (display only, never authorization).
- A bot-authored private message is answered without a claim, since no module can act on it.
- Measured: 40 concurrent updates in a cold chat, 40/40 claimed, 0 refused (was 38/40);
  52 updates before the first refusal in a sequential run (was 28).
- 30 new tests; 518 total across 13 suites.

## 0.5.0 — 2026-12-03 (NEXUS Phase 1: foundation)

- Added `/menu`, `/cancel`, `/admin`, `/health`; `/start` now registers the account and
  opens the NEXUS main menu in private chats.
- Added the NEXUS interface: twelve module entries, owner console, localized menu labels
  for English, Bengali and Arabic, and single-message navigation.
- Added `TelegramUser` (account registry, preferences, conversation state) and
  `TelegramSystemEvent` (privileged action audit).
- Role is reconciled against the server-side owner allowlist on every contact.
- Every unbuilt module is labelled with its phase instead of faking a control.
- 119 new tests; 488 total across 11 suites.

Production is build **0.6.6**. Everything below marked "source" is committed but not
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
