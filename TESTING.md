# Testing

## Running everything

```bash
npm install
npx tsc --noEmit
MINIFY=1 npm run build
node tests/run-all.mjs      # bundles each pure module, then runs every suite
```

Individual suites bundle their module first, for example:

```bash
npx esbuild src/modules/welcome/template.ts --bundle --format=esm \
  --platform=node --outfile=tests/.template.mjs
node tests/welcome.test.mjs
```

## What is covered

| Suite | Tests | What it proves |
|---|---|---|
| forward | 65 | filters, caption modes, dedupe, failure classification, retry policy |
| channel | 57 | references, capability, post typing, isolation, dedupe, failure paths |
| groupmanager | 46 | live-versus-stored reads, statistics honesty, roles, callback forgery |
| moderation | 62 | decision matrix, protections, dry run, idempotency, concurrency, expiry |
| filters | 64 | URL parsing, domain matching, regex refusal, policy paths |
| welcome | 25 | template validation, escaping, fallback, single-pass substitution |
| antispam | 22 | eight detectors, window expiry, state bounds |
| warnings | 17 | cursor pagination, duplicate handling, expiry |
| permissions | 11 | role matrix, unknown role fails to member |
| inventory | — | no dead command, every admin command gated |

## Synthetic versus real

Every Telegram interaction in the test suite goes through a fake API. **No real member
has been moderated, welcomed or broadcast to.** Fake responses are never recorded as
delivered: the executor sets `telegram_ok` only from a confirmed call, and a dry run is
always `false`.

## Regressions

Phases 2 through 5 all run together. A change to shared code must keep every suite green
before it is committed.
