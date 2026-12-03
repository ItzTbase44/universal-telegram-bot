# Security

## Authorisation

Every command checks authorisation server-side in the handler, never from callback data
or a menu. Group commands require owner or verified group administrator. Owner commands
require the owner allowlist. Unknown roles resolve to the least privileged answer.

## Protections

Moderation refuses to target: the actor themselves, any bot, the owner, an unverified
member, or a group administrator without an explicit owner override. Owners are exempt
from automated judgement.

## Callback authorisation

Every inline button carries its chat id. `authorizeCallback` refuses when the callback
chat differs from the current chat, when the actor's Telegram status cannot be read, or
when the group is unregistered. Owner exemption applies only after the chat check, so a
forged button is refused even for an owner.

## Channel isolation

Channel configuration lives in its own entities and is reachable only from owner-only
commands. A group administrator cannot read or change channel settings, and a channel
administrator cannot reach group settings. Registration verifies with Telegram that the
chat is a channel and that the bot administers it before anything is stored.

## Forwarding

Routes are owner-only. The bot must administer the destination before a route is created,
verified with Telegram at that moment. Caption customisation is literal text with no
variables, so a message cannot inject content into a caption. Protected content is not
copied; the failure is recorded rather than reported as success.

## Fail closed

- A failed configuration read returns nothing and is never served stale.
- A failed permission check disables enforcement.
- A failed idempotency read is treated as already done.
- An unreadable mode value can never enable a path: moderation defaults to off, filters
  default to dry.

## Injection

Welcome templates are plain text. Both the template body and every substituted value are
HTML-escaped, substitution is a single pass, and unknown variables are rejected at save
time. Filter regex is refused before compilation if it contains a backreference, a nested
quantifier, a quantified alternation or lookbehind, and input is truncated to 1000
characters before any pattern runs.

## Secrets

No token, webhook secret or credential is stored in the repository, in an entity, or in
an audit record. Audit rows hold fingerprints and lengths, never message text.

## Not claimed

No penetration test has been performed. No live attack has been attempted against the
deployed bot from this source. Exactly-once processing is not claimed.

## Snapshot quarantine (build 0.6.10)

Only an owner can quarantine snapshots, and only from the private chat console. The operation
marks records, writes an audit event and returns counts. It cannot delete a record, cannot move
a record between communities, and never reads or prints a configuration body, so it exposes no
member data, invite link or credential. Quarantined rows are excluded from `history()` and
`latest()` by chat id, which is what stops them from being offered as rollback targets.
