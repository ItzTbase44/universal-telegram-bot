# Runtime notes

Two findings from live deployment that are not obvious from documentation. Both were
discovered by testing, not assumption.

## grammY must be imported from its web build

grammY's `package.json` maps the `node` export condition to a CommonJS build that requires
`abort-controller` and `node-fetch`. Deno resolves the `node` condition for `npm:grammy`,
so `new Bot(token).init()` failed with `AbortController is not a constructor`.

Import `grammy/web` instead. That build uses the platform's own `fetch` and
`AbortController`, which Deno 1.40.2 provides. `build.mjs` rewrites the specifier to
`npm:grammy@1.48.0/web` and refuses to emit a bundle otherwise.

## grammY 1.48 does not initialise inside handleUpdate

`bot.handleUpdate()` throws `Bot not initialized!` unless `botInfo` is known. Earlier
versions called `init()` implicitly. The entry now calls `await bot.init()` once per
instance and guards it with `bot.isInited()`.

A failed init returns 503 so Telegram retries, because the update was not processed. A
failed handler returns 200, because a 5xx there would make Telegram redeliver the same
broken update forever.

## Duplicate suppression is per instance

The entry keeps a 10 minute in-memory map of `update_id` values. Testing showed it works
within a warm instance and fails across instances: the third delivery of one `update_id`
was processed again because it reached a different instance. Durable suppression belongs
with the entity store, not in process memory.

## Function logs

`get_backend_function_logs` returns nothing for this function, so structured audit lines
written to the console are not retrievable. Delivery was proven instead by reading the
`message_id` returned from a real `sendMessage`.
