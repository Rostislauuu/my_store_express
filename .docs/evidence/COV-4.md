# COV-4: untested and weakly tested areas, ranked by risk

**Card item:** identify untested or weakly tested areas of code.

These are from the full run on 2026-11-20 (224 tests: 98.1% statements, 90.7% branches, 99.4% functions, 98.9% lines). Risk here means what breaks for a customer, staff member or the business if this code is wrong, multiplied by how likely a change is to break it unnoticed. The percentage is not the measure.

## Already fixed in this pass

These were the riskiest gaps in the baseline ([COV-3](COV-3.md)), so they got tests first:

| Area | Why it was high risk | Now |
|---|---|---|
| Auth stage A and B (`modules/auth`, 35%) | Sessions, refresh-token reuse, password change and reset decide who can act as whom | Every status of every endpoint (`auth.test.js`, `auth-email-flows.test.js`) |
| Role changes (`admin-users`, 49%, 0 branches) | The last-admin rule and self-change guard | `admin-users.test.js`, including two admins demoting each other at once |
| `TRUST_PROXY` (`create-app.js:23`) | Wrong behind a proxy: either every customer shares one rate limit, or anyone can choose their IP with `X-Forwarded-For` | Both directions tested in `security.test.js` |
| The email-domain gate on register (`fields.js:86-88`) | Turned on in production, never run in a test | Stubbed DNS in `security.test.js` and `email-domain.test.js` |
| Outbox claim time (`email-outbox` model) | **A bug, found by these tests.** New rows took the API's clock as `next_attempt_at`, while the claim compared with Postgres's `now()`. Any skew left fresh emails "not due", so the flush after commit sent nothing | Defaults to the database's clock. The regression test runs with the API clock a minute ahead |

## What's left, highest risk first

| # | Where | What isn't tested | Risk | Suggested action |
|---|---|---|---|---|
| 1 | `outbox.service.js:133-134` | `runFlush()` called while a flush is already running. It sets `rerun` and loops, so a row committed mid-flush is sent in the same cycle | **Medium.** If the loop broke, nothing would fail. Emails would just wait for the next poll (`EMAIL_OUTBOX_POLL_MS`), which looks like "email is slow", not a bug | A test that queues a second email from inside a stubbed `send()` and expects both sent in one flush |
| 2 | `multipart.js:23-26` | multer's `LIMIT_FIELD_VALUE` and its catch-all error codes | **Low to medium.** Staff would see the wrong sentence for an oversized `data` part or an odd form, but nothing would be stored | Two upload tests: a 17 kB `data` part and a second `data` field |
| 3 | `process-image.js:34` | The second half of the format check: an image `sharp` can read whose header names a different format than its magic bytes, or has no size | **Low.** A disguised file (a PNG signature in front of HTML) is already refused and tested (`images.test.js`), because `sharp` can't read it. Both checks read the same bytes, so this half is a backstop | A crafted fixture only if the image code changes |
| 4 | `models/auth-token.js:35` | The `usable` scope | **Low: dead code.** Nothing calls `AuthToken.scope("usable")`; `consumeToken()` checks `row.isUsable()` instead | Delete it, or use it in `consumeToken()`. Don't test it for the number's sake |
| 5 | `auth.service.js:40`, `email-flows.service.js:205`, `reservations.service.js:146` | A database error that *isn't* the expected unique violation, rethrown from a `catch` | **Low.** The rethrow ends at the error handler's 500 path, which is tested (`security.test.js`) | None needed |
| 6 | `reservations.sweeper.js:18-22`, `27` | A sweep starting while the last one still runs | **Low.** `FOR UPDATE SKIP LOCKED` already makes two sweeps safe (race suite, "two sweeps at once"). The guard only saves work | None needed |
| 7 | `error-handler.js:11-13` | An error after the response headers were sent | **Low.** No route streams responses yet | Test it when M7's EJS views or any streaming arrive |
| 8 | One-sided `??` and `\|\|` fallbacks: `request-id.js:9` (a client-sent id), `rate-limit.js:12-14` (`req.ip` missing), `request-meta.js:3-7`, `roles.js:6` (an unknown role), `normalize-email.js:3`, `image-store.js:10`, `cart.errors.js:19`, the catalog and cart serializers | The defensive side of a fallback | **Low.** Each is one expression with an obvious result | Cover them only when the code around them changes |
| 9 | `logger.js:3-5` | `console` wrappers | **None.** `test/setup.js` replaces them to keep test output quiet | Leave as is (see [COV-9](COV-9.md)) |

## Gaps the report can't show

Coverage misses these by nature ([COV-8](COV-8.md), [COV-10](COV-10.md)), so they're listed separately:

- **SQL inside strings.** `FOR UPDATE`, `SKIP LOCKED`, the partial unique index on pending holds. The race suite covers them by behaviour.
- **Migrations and seeders.** They run in a child process, so they never appear. Covered by migrate, undo all, migrate on an empty database (M1).
- **The real email provider.** It's stubbed in every test until M8 adds SendGrid and Nock (TEST-9).
- **`fe`.** It has no test runner yet (F2: Vitest, React Testing Library, MSW).
