# COV-8: improve coverage without writing meaningless tests

**Card item:** improve coverage without writing meaningless tests.

The checkout's safety rests on one line of SQL: `FOR UPDATE` in `lockProducts()` (`be/src/modules/reservations/reservations.service.js`). It sits inside a string, so a coverage tool can't see it. The experiment below asks whether coverage can tell a test that proves the lock works from one that only runs the code.

## The experiment (2026-11-20)

The same file was measured four ways: one happy-path checkout test, then the race suite, each with the real code and with `FOR UPDATE` removed from `lockProducts()`. The file was restored afterwards and compared byte for byte.

| Run | Tests | Stmts | Branch | Funcs | Lines |
|---|---|---|---|---|---|
| A. One happy-path test (`holds the whole cart…`), real code | 1 passed | 50% | 26.8% | 64.7% | 52.6% |
| B. Race suite (`test/race`), real code | 15 passed | 75% | 57.1% | 82.4% | 80.3% |
| C. One happy-path test, **no lock** | 1 passed | 50% | 26.8% | 64.7% | 52.6% |
| D. Race suite, **no lock** | **2 failed**, 13 passed | not recorded | | | |

Without the lock, D failed in two places:

- **Race 1:** two customers, one unit. Both got it, so the "specific 409" assertion found no `409`.
- **Race 3:** 50 customers, 10 units. `reserved` passed `on_hand`, so the holds oversold.

## What it shows

- **A and C are identical, and both pass.** Coverage didn't change when the code stopped being correct. A coverage number can't tell a test that proves something from one that only runs the code.
- **The race suite moves coverage too (A → B), but that's not why it's there.** Its value is the assertions: exactly one winner, `reserved ≤ on_hand`. Any test that ran `reserveCart()` would raise the numbers by the same amount.
- **The negative control** (`PoC negative control` in `be/test/race/reservations.race.test.js`) is the same idea from the other side. A deliberately naive copy of the step oversells, and the race assertions catch it. If they passed against the naive version, they'd be meaningless however much they covered.

## How this repo raises coverage without meaningless tests

1. **Start from behaviour, not from red lines.** The 2026-11-20 auth tests follow the AUTH_DFA section 8 table (every status code of every endpoint). The coverage gain, auth from 35% to about 99%, followed from that. Lines weren't the target.
2. **Every test asserts an outcome a user or attacker would notice:** a cookie attribute, a status, a row in the audit log, a token that stops working. A test that only calls a function and checks nothing doesn't count.
3. **Where a property is about concurrency, prove it with real concurrency** (the race suite, and the two flushers in `background-jobs.test.js`), never with a mock.
4. **Lines that stay uncovered are ranked by risk in [COV-4](COV-4.md)** instead of being covered for the number's sake. `logger.js` stays at 50%, because testing `console.log` proves nothing.
