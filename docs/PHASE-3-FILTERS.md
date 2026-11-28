# Phase 3 — Anti-link and content filter (source complete, NOT deployed)

Status: implemented and unit tested. Not deployed. Production remains build 0.4.0.

## What it detects

Links and domains, Telegram and third-party invites, blocked and exempt keywords,
regex rules, phone numbers and email addresses, forwarded content, and blocked media
types.

## No network access

A message never causes an HTTP request. A link is judged only by its own scheme, host
and path. **A shortener or redirector therefore cannot be resolved**, which is a real
limitation: `bit.ly/x` is judged as `bit.ly`, not as its destination.

## Regex safety

JavaScript cannot interrupt a running regex, so unsafe patterns are refused before they
run. `validateRegex` rejects:

- backreferences (`\1`), which defeat linear matching
- a quantifier applied to a group that already contains one, the `(a+)+` and `(.*)*`
  shapes
- quantified alternation (`(a|aa)+`)
- lookbehind
- patterns over 200 characters, more than six unbounded quantifiers, or unknown flags

Compiled patterns are cached (bounded to 200). Input is truncated to 1000 characters
before any pattern runs. A rejected rule is skipped, never executed.

## Link policy

| Policy | Behaviour |
|---|---|
| `allow` | links permitted unless a `domain_deny` rule matches |
| `deny` | every link flagged |
| `allowlist` | only domains matched by a `domain_allow` rule are permitted |

Domain matching is host-aware: `example.com` matches `a.example.com`, and does not match
`notexample.com` or `example.com.evil.net`.

## Modes

`off`, `dry`, `active`. Filtering **defaults to dry** for a group whose setting is
missing or unreadable, so an unparseable value can never enable action. In `active` the
event records `would_act`; nothing is deleted, muted, kicked or banned in this build.

## Cost

A group with filtering off costs one cached config read and nothing else. A group with
filtering on adds one cached rule read per five minutes. Only a message that trips a
filter writes an event row, and one row is written per rule kind, not per match.

## Rules

Stored per group in `TelegramFilterRule`, cached for 300 seconds, capped at 60 rules per
group. A rule never applies outside its own group.

## Commands

`/filters`, `/filters mode`, `/filters links`, `/filters block <flag> on|off`,
`/filters list`, `/filters remove <id>`, `/addfilter <kind> <pattern>`,
`/removefilter <id>`, `/links`. All owner or group-admin only, group-scoped.

## Tests

64 tests: URL extraction, domain matching, invite classification, regex rejection of
every catastrophic shape, input truncation timing, keyword boundaries, contact
detection, each policy path, dedupe, and an alternating-input concurrency check.

## Not done yet

- Nothing acts on a detection.
- No URL reputation lookup; deliberately no network calls.
- Media restrictions cover type only, not content.
- Live Telegram delivery of a filter action is pending; this build takes no action.
