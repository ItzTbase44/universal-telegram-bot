# Deployment runbook

## 1. Secrets

Base44 holds these as encrypted secrets and injects them as environment variables.

| Name | Meaning |
| --- | --- |
| `TELEGRAM_BOT_TOKEN` | Token from BotFather for the dedicated bot |
| `TELEGRAM_WEBHOOK_SECRET` | Random string, also passed to Telegram as `secret_token` |
| `TELEGRAM_OWNER_IDS` | Comma separated numeric Telegram user IDs |

Generate the webhook secret with:

```bash
openssl rand -hex 32
```

## 2. Build and deploy

```bash
npm run build
```

Then deploy `dist/telegramWebhook.js` as the `telegramWebhook` function. The file is single
and self contained apart from the `npm:grammy@1.48.0` import.

## 3. Register the webhook with Telegram

```bash
curl -s "https://api.telegram.org/bot$TELEGRAM_BOT_TOKEN/setWebhook" \
  -H 'content-type: application/json' \
  -d '{
    "url": "https://base44.app/api/apps/6b0b3e6880bf13414e025c88/functions/telegramWebhook",
    "secret_token": "'"$TELEGRAM_WEBHOOK_SECRET"'",
    "allowed_updates": ["message", "callback_query", "chat_member", "my_chat_member"]
  }'
```

Confirm what Telegram actually stored:

```bash
curl -s "https://api.telegram.org/bot$TELEGRAM_BOT_TOKEN/getWebhookInfo"
```

Check `url`, `pending_update_count` and `last_error_message`. A non-zero pending count with
an error means updates are not being delivered and the bot is deaf.

## 4. Verify the function itself

```bash
curl -s https://base44.app/api/apps/6b0b3e6880bf13414e025c88/functions/telegramWebhook
```

Expect `ok: true` and an empty `missing` list once all three secrets are set. Before that,
`ok` is `false` and `missing` names exactly what is absent.

## 5. First contact

Message the bot with `/start`. It replies with your numeric Telegram user ID. Put that
number in `TELEGRAM_OWNER_IDS`, redeploy, and `/status` unlocks.

## Rollback

Redeploy the previous `dist/telegramWebhook.js`. To stop all traffic immediately, call
`deleteWebhook` on the bot. The function then receives nothing.

## Dedupe store and retention

The webhook depends on the `TelegramUpdate` entity. Create it before deploying, or every
update returns 503 and the bot stays silent by design rather than processing unclaimed.

Retention runs as the "Telegram Update Retention Cleanup" workflow, daily at 03:00
Asia/Riyadh, calling the `cleanupTelegramUpdates` function. It deletes only records past
`expires_at`, so a live claim is never removed. To run it on demand:

```bash
curl -s https://base44.app/api/apps/6b0b3e6880bf13414e025c88/functions/cleanupTelegramUpdates
```

## Minified deploy artifact

`MINIFY=1 npm run build` produces the artifact that is actually deployed, about 11 KB.
It is minified so the whole file fits the function editor and deploys cheaply. The readable
source of truth is `src/` in this repository; `dist/` is generated and not committed.

Always deploy the build output. A hand-assembled copy of the bundle once shipped a subtle
defect that made every request return 503 while the equivalent source ran correctly in a
probe.
