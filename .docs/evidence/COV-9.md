# COV-9: how mocking affects coverage

**Card item:** understand how mocking can affect coverage results.

Two modules were measured with and without their stubs on 2026-11-20. Each run used one test file and `--coverage.include` narrowed to the module.

## The reservations sweeper: real database vs stubbed outage

`be/src/modules/reservations/reservations.sweeper.js`, from `test/integration/background-jobs.test.js`:

| Run | Stmts | Branch | Funcs | Lines |
|---|---|---|---|---|
| a. Real database only (`sweep() releases expired holds…`) | 54.8% | 17.6% | 33.3% | 61.5% |
| b. Plus the stubs (`sequelize.transaction` rejecting with a `ConnectionError`, then a generic `Error`) and the fake `setInterval` | 96.8% | 76.5% | 100% | 100% |

The stubs nearly double the numbers, because a healthy Postgres never takes the outage branches. That coverage is real, since the code did run. But it proves the sweeper handles **the error the test built**, `new ConnectionError(new Error("connect ECONNREFUSED…"))`. A real outage raises a subclass such as `ConnectionRefusedError` or `ConnectionAcquireTimeoutError`. That one still matches `instanceof ConnectionError`, but only because Sequelize's class hierarchy says so, and the stub doesn't check it.

## The email module: stub transport vs real flows

`be/src/modules/email/**`:

| Run | File | Stmts | Branch | Funcs | Lines |
|---|---|---|---|---|---|
| c. Outbox tests, **stub transport** | `outbox.service.js` | 94.7% | 82.4% | 100% | 95.5% |
| | `transports/index.js` | 40% | 0% | 0% | 40% |
| | `transports/log.transport.js` | 37.5% | 100% | 0% | 37.5% |
| d. Email flows through HTTP, **nothing stubbed** (the poller is off in tests) | `outbox.service.js` | 28.9% | 14.7% | 20% | 31.3% |
| | `transports/index.js` | 40% | 0% | 0% | 40% |
| | `transports/log.transport.js` | 37.5% | 100% | 0% | 37.5% |

## What it shows

1. **A stub hides the thing it replaces.** In run c, `sendRow()` is fully covered, yet the real transport's `send()` never runs. Its 37.5% is only the lines that execute when the file is loaded (`require` calls and function declarations). A report can show "sending email: 95%" while no provider code ran at all. Before `test/unit/email-transports.test.js` existed, the full suite left the log transport at 37.5% for exactly this reason.
2. **A stub reaches the error branches that are hard to reach for real.** That's the right way to test outage handling (run b), but the numbers count those branches as covered against a simulated failure. M8's Nock tests (TEST-9) cover the gap for SendGrid, by checking the real HTTP request and the provider's real error responses.
3. **Stubs in shared setup skew every file.** `test/setup.js` replaces `logger.info` and `logger.warn` to keep output quiet, so `logger.js` reports 50% in every run, whatever the tests do.
4. **Real, unstubbed tests can cover less of a module while proving more about the system.** In run d, a password reset goes through HTTP, a transaction and the outbox row, but never sends anything.

## Rule of thumb used here

Stub at the edge of the process, such as the DNS resolver, the email provider, the clock, or the database *failing*. Use the real thing inside it, such as Postgres for anything about locks. Then read a module's coverage together with how its tests run, because a stubbed module's numbers say less than a real one's.
