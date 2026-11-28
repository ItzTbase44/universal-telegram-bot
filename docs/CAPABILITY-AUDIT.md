# Capability audit

Findings from inspecting the actual platform before any code was written. Each row was
tested or read from the provider's own documentation. Nothing here is assumed.

## Base44 platform

| Question | Finding | How it was established |
| --- | --- | --- |
| Can a backend function receive a public HTTPS POST? | Yes | Deployed a probe and called it unauthenticated from outside the platform: HTTP 200 |
| Does that endpoint require app authentication? | No, the function decides | Same probe returned data with no credentials |
| Can a function reach Telegram? | Yes | `api.telegram.org` answered with its own 401 for an invalid token, so TLS and routing work |
| Can a function import npm packages? | Yes, via pinned `npm:` specifiers | `npm:grammy@1.48.0` loaded and ran |
| What runtime do functions use? | Deno 1.40.2 | Reported by the probe |
| Can a function import local modules? | No. Single file per function | Platform function documentation |
| Is there a scheduler? | Yes. Cron, fixed interval, one-time, plus entity triggers | Workflow guide |
| Minimum schedule granularity | 5 minutes | Workflow guide |
| Can a scheduled run call a backend function? | Yes | Workflow guide, `invoke_backend_function` |
| Is there app storage? | Yes, entity records with schemas | Platform data capability |
| Can secrets be stored? | Yes, encrypted, injected as environment variables | Secrets capability |
| Does a workflow have jq access to secrets? | No. Only a backend function can read them | Workflow guide |

## Telegram, two different things

| Question | Base44-managed Telegram channel | Own bot from BotFather |
| --- | --- | --- |
| Connect method | Activation code in the agent editor | Token pasted into Base44 secrets |
| Token exposed to the workspace | No | Yes, because you own it |
| Set its own webhook | No, Base44 owns it | Yes |
| Call arbitrary Bot API methods | No tool exists for this | Yes, any method |
| Group admin actions (ban, mute, delete) | Conversational only, no admin enforcement | Yes, with the right admin rights |
| Post to channels | Not scriptable | Yes, where the bot is an admin |
| Forward between routes | Not scriptable | Yes |
| Scheduled broadcasts | Owner-directed only | Yes, within rate limits |
| Use for this project | Owner chat surface | The product itself |

Consequence: the Super Bot uses its own bot. Connecting that same bot to the Base44
Telegram channel would hand its webhook to Base44 and silence the bot, so the two must
stay separate.

## Telegram Bot API constraints that shape the design

- A bot cannot create groups or channels. The owner adds it, then it manages them.
- Privacy mode is on by default, so a bot in a group only receives commands, replies and
  mentions. Anti-spam over all group traffic requires disabling privacy mode in BotFather.
- A bot can only message users who started it, or chats it belongs to. There is no way to
  message arbitrary users, and no scraping.
- No native scheduled messages for bots. Scheduling runs on Base44 workflows.
- Roughly 20 messages per minute to one group, and about 30 per second overall. Broadcasts
  need pacing and retry, not a loop.

## GitHub

| Question | Finding |
| --- | --- |
| Connector available | Yes, `github`, OAuth |
| Scopes granted for this workspace | `repo`, `read:user`, `read:org` |
| Write access to the target repo | Verified: `admin`, `maintain`, `push` |
| Repo state before this phase | One commit, a 3 line README, standard MIT license |
| Webhook triggers available | Yes, for push, pull requests, issues, releases and more |
| Used for | Source of truth and version control only. Not the runtime. |
