# Phase 7 — Advanced channel manager (source complete, NOT deployed)

## Status

Implemented and tested against mock updates. **Channel post monitoring cannot work in
production as configured**, and this is a blocker, not a pending nicety:

`allowed_updates` on the live webhook is `message`, `callback_query`, `chat_member`,
`my_chat_member`. Channel posts arrive as `channel_post` and `edited_channel_post`, which
are **not** in that list. Changing it is forbidden by the standing constraints, so it has
not been changed. No live channel post has been observed, and none is claimed.

`/channel` reads `getWebhookInfo` and reports this honestly on screen: it says
"not delivered" rather than showing a green status.

## Commands

`/channel`, `/addchannel`, `/channels`, `/channelinfo`, `/channelsettings`,
`/removechannel` — **owner only**, because a channel is not a group and must not be
reachable by a group administrator.

Registration requires Telegram to confirm three things before anything is stored: the
chat exists, its type is `channel`, and the bot is an administrator there. A group id is
refused by the `-100` prefix rule and again by the type check.

## Isolation

`TelegramChannel` and `TelegramChannelPostEvent` are separate entities from
`TelegramGroup`. A channel row can never be reached by a group code path and the reverse
holds. There is no shared configuration table and no shared cache.

## Duplicate prevention

Two layers. The durable update claim already blocks a replayed `update_id`. On top, a post
is checked by `chat_id + message_id + kind` before it is recorded, and an unreadable store
**fails closed**: it refuses to record a possible duplicate rather than risk a double.

An edit is a separate event from the original post, so both are stored and both are
distinguishable.

## What is stored

`chat_id`, `message_id`, `kind`, `post_type`, `has_caption`, `text_length`, timestamps.
**The post body is never stored.** Length and type only.

## Permissions

`permissions_ok` means the bot is an administrator in the channel, which is the actual
requirement for receiving channel posts. Post, edit and delete rights are read and shown
as a separate line, because monitoring does not need them but later phases will. A right
that cannot be read is reported as unreadable, never as granted.

## Tests

57 tests: reference parsing including every rejection path, capability detection,
post typing, registration and duplicate registration, per-channel isolation of patches,
unregister behaviour, post deduplication, edit-versus-post separation, and failure
behaviour for an unreadable store.

## Blockers

1. **`channel_post` and `edited_channel_post` are absent from `allowed_updates`.** Channel
   monitoring is dead in production until that changes. Changing it requires separate
   approval.
2. `getWebhookInfo` is read to report capability. If that call fails the screen says
   unknown rather than assuming delivery.
