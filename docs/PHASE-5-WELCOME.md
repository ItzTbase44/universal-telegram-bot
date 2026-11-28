# Phase 5 — Welcome, goodbye and rules (source complete, NOT deployed)

## Behaviour

A new member triggers the welcome template, a departing member triggers the goodbye
template. Both are off until an administrator enables them. `/rules` shows the group's
rules; `/setrules` writes them; the welcome message can carry a Rules button.

## Templates

Variables: `{first_name}`, `{last_name}`, `{username}`, `{user_id}`, `{chat_title}`,
`{member_count}`. Anything else is rejected at save time and named in the reply, so a
typo never silently renders as literal braces.

Rendering is **plain text**. The template body and every substituted value are
HTML-escaped, so an administrator cannot inject markup and a member's display name
cannot break the message. A template is capped at 1000 characters.

Substitution is a **single pass**. A member whose display name contains `{chat_title}`
cannot cause a second round of substitution.

## Fallbacks

No username: the first name is used, and the render reports that a fallback happened.
No first name either: a neutral word is used, so a message is never "Welcome, ."
`{member_count}` is fetched from Telegram only when the template asks for it.

## Cost

Both hooks fire on join and leave events only, never on ordinary messages, so the
clean-message cost is unchanged at 2.00 reads. The group config read uses the existing
detect tier cache.

## Safety

- Every failure is contained. A rejected template or a Telegram error is logged and
  never stops another module.
- A bot joining is skipped and logged as skipped, not failed.
- `sent` is recorded only when Telegram confirmed. `skipped` and `failed` are separate,
  so a disabled feature is never counted as a delivery failure.
- The Rules button carries `w:rules:<chatId>` and the handler refuses when the callback
  chat does not match the current chat, so one group's button cannot surface another
  group's rules.
- Cleanup deletes the "X joined" service message, best effort. A missing permission
  never turns a delivered welcome into a failure.

## Commands

`/welcome`, `/goodbye`, `/setrules` — owner or group admin, group only.
`/welcome on|off|set|preview|cleanup|button`, `/goodbye on|off|set|preview`.
`/rules` is public to group members.

## Tests

25 tests: validation, every variable, fallback paths, HTML escaping of values and of the
template body, attribute break-out, variable-injection attempt, whitespace collapsing and
the preview fixture.

## Limitations

- Plain text only. Administrators cannot use bold or links in a template.
- No per-member welcome delay or rate limit; a burst join posts one message per member.
- Live join and leave delivery is **unverified**; every test is synthetic.
