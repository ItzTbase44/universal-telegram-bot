# Command and UI Reference (build 0.3.0)

Every command listed here has a working handler. Every button listed here resolves to a
real screen. `tests/inventory.mjs` fails the build if that stops being true.

## Commands

| Command | Scope | Role | Where | Purpose |
|---|---|---|---|---|
| `/start` | public | everyone | private, group | Identity and build info |
| `/help` | public | everyone | private, group | Role-aware command list |
| `/id` | public | everyone | private, group | User, chat and topic IDs |
| `/ping` | public | everyone | private, group | Latency, uptime, build |
| `/rules` | group | everyone | group | Stored group rules, or "none configured" |
| `/register` | admin menu | owner | group | Register the group, verify bot rights |
| `/unregister` | admin menu | owner | group | Disable and unregister the group |
| `/panel` | owner chat | owner | private only | Control center |
| `/status` | owner chat | owner | private, group | Module and build status |
| `/groups` | owner chat | owner | private, group | Registered groups |
| `/logs` | owner chat | owner | private, group | Recent audit events |

## Telegram menu scopes

Applied by `scripts/set-commands.mjs`, which reads `src/commands/scopes.json`, the same
file the runtime catalog reads.

| Scope | Commands |
|---|---|
| default | start, help, id, ping |
| all_private_chats | start, help, id, ping |
| all_group_chats | start, help, id, ping, rules |
| all_chat_administrators | start, help, id, ping, rules, register, unregister |
| chat (each owner id) | start, help, id, ping, panel, status, groups, logs |

**Limitation:** Telegram cannot scope a menu to "the bot owner" inside a group, so
`/register` and `/unregister` are visible to group administrators and refused
server-side for everyone else. The menu is presentation; `isOwner` is the control.

## Callback routes

| Data | Screen |
|---|---|
| `panel:home`, `panel:refresh`, `nav:back` | Control center root |
| `panel:groups` | Group manager |
| `panel:status` | System status |
| `panel:logs` | Activity logs |
| `panel:security` | Security overview |
| `panel:help` | Help |
| `group:list` | Registered groups |
| `group:view:<chat_id>` | Group detail, read-only |
| `group:ruleslist` | Rules overview |
| `group:rules:<chat_id>` | Rules for one group |
| `nav:close` | Dismiss |

Anything else, including the retired `p:` namespace and malformed ids, gets a friendly
expired notice. Every callback is answered, so the client spinner never hangs.

Chat IDs in callback data are only used to look up a stored record after the owner
check. They are never trusted as authority.

## Removed

21 dead group commands and 9 dead default commands were cleared from every scope,
including `/ban`, `/kick`, `/mute`, `/warn`, `/lock`, `/unlock`, `/antispam`,
`/slowmode`, `/mytickets`, `/newticket`, `/profile`, `/language`, `/menu`, `/welcome`,
`/goodbye`, `/support`. None of them ever had a handler in this codebase.

## Known limitations

- A reply that Telegram rejects (bot removed from the chat) is recorded as a failed
  update. The command logic has already run and its database write stands.
- `/panel` refuses to render in a group and points the owner to private chat.
- Group settings are read-only in this build.
