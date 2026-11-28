# AuditLog entity design

Persisted audit trail. Created in the storage step of Phase 2, written through the existing
`AuditSink` interface, so no handler changes when it lands.

| Field | Type | Notes |
| --- | --- | --- |
| `actor_id` | number | Telegram user ID, null for system events |
| `actor_username` | string | As reported by Telegram, may be empty |
| `chat_id` | number | Where it happened |
| `chat_type` | string | private, group, supergroup or channel |
| `action` | string | For example `command:ban` or `owner_gate` |
| `outcome` | string | allowed, denied or error |
| `detail` | string | Short context, truncated |
| `created_date` | datetime | Set by the platform |

Rules:

- Append only. No handler may update or delete an audit row.
- Owner commands, denials and every moderation action must be recorded.
- `detail` is truncated at 80 characters so payloads cannot bloat the table.
