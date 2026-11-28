# TelegramUpdate entity

Durable claim store that makes webhook processing at-most-once. Created in Phase 1
hardening and used by the webhook on every request.

| Field | Type | Notes |
| --- | --- | --- |
| `update_id` | number | Telegram update id. Not unique in the database; the claim protocol handles that |
| `claim_token` | string | Random UUID per attempt. Never a credential |
| `state` | string | `pending`, `processing`, `done`, `failed` or `released` |
| `chat_id` | number | Audit |
| `chat_type` | string | Audit |
| `update_kind` | string | message, callback_query, chat_member and so on |
| `command` | string | Command name when the update is a command |
| `actor_id` | number | Telegram user id of the sender |
| `attempts` | number | How many claims have been made |
| `claimed_at` | string | ISO timestamp, drives the lease |
| `finished_at` | string | ISO timestamp |
| `error` | string | Short reason, truncated to 200 characters, never a secret |
| `expires_at` | string | Retention deadline used by cleanup |

Rules:

- Never stores a bot token, webhook secret, message body or user credential.
- A record in `done` or `failed` blocks any replay of the same `update_id`.
- A `processing` record older than the 120 second lease may be taken over.
- Expired records are deleted daily by the Telegram Update Retention Cleanup workflow.
