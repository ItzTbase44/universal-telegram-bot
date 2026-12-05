# Capability Matrix

Legend: NI not implemented · IM implemented · UT unit tested · IT integration tested ·
SV synthetic verified · LV live verified · PE production enabled · BL blocked.

| Capability | NI | IM | UT | IT | SV | LV | PE | BL |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Webhook auth + 8 subscriptions | | | | x | | x | x | |
| Update dedupe + claim store | | | x | x | | x | x | |
| Action Journal (7 states) | | | x | x | x | x | x | |
| DNA history / rollback | | | x | x | x | x | x | |
| Templates | | | x | x | | x | x | |
| Smart Clone apply | | x | x | x | | | | x |
| Forum topics | | x | x | | | | | x |
| Moderation executor | | x | x | x | | | | x |
| Membership evidence + anti-raid | | | x | x | x | x | x | |
| Security modes | | x | x | | | | | x |
| Captcha sessions | | x | x | | | | | x |
| Relay rules + copy/forward | | | x | x | x | x | x | |
| Relay real member message | | | x | x | | | | x |
| Gate join requests | | | x | x | x | x | x | |
| Gate successful approval | | | x | x | | | | x |
| Invite links (show once) | | x | x | | | x | x | |
| Invite links encrypted store | | | | | | | | x |
| Super owners + entitlements | | | x | x | x | x | x | |
| Delegated owners | | | x | x | x | x | x | |
| Granular RBAC matrix | x | | | | | | | |
| AI interpreter + policy gate | | x | x | x | x | x | x | |
| AI provider answers | | | | | | | | x |
| Flow / Studio / Vault / Insight / Support | x | | | | | | | |
| Durable scheduler | | | | | | | | x |
