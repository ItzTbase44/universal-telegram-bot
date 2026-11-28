# Phase 2 — Anti-spam and anti-flood (source complete, NOT deployed)

Status: implemented and unit tested. Not deployed. Production remains build 0.4.0.

## What it does

Eight detectors run over every group message: flood, duplicate text, mention spam,
emoji spam, punctuation runs, oversized messages, and a combined new-member rule for
members inside a grace window.

## Modes

| Mode | Behaviour |
|---|---|
| `off` | no detection at all |
| `dry` | detect, check exemptions, write one `TelegramSpamEvent` |
| `active` | same as dry, but records `would_act` instead of `logged` |

**Nothing is deleted, muted, kicked or banned in this build.** "active" records intent
only. The action arrives with the moderation engine.

## Cost

The clean path costs one cached configuration read and nothing else: no Telegram call,
no database write. Only a message that trips a rule pays for an exemption check and one
audit row. Detection configuration uses the new `detect` cache tier (300s); every
destructive path still uses `getGroupForAction`, which always re-reads.

## State and its limits

Sliding windows live in memory per isolate and are bounded to 4000 keys. They are
deliberately not durable: persisting every message would cost a database write per
message. A cold start resets the windows, which can only cause a missed detection,
never a false accusation.

## Exemptions

Owners are exempt from the configuration list at no cost. Everyone else is verified
with Telegram and cached for five minutes. If Telegram cannot confirm the member, the
message is skipped entirely: no finding is written against a member whose status is
unknown.

## Not done yet

- Nothing acts on a detection.
- Duplicate media detection is not implemented; only text is hashed.
- Per-rule enable/disable is not exposed yet; the mode is per group.

## Tests

22 unit tests cover every detector, window expiry, state bounds, reset, severity
ordering and the text helpers.
