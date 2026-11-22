# COV-3: reading and analysing the coverage report

**Card item:** read and analyze coverage reports.

`npm run coverage` (from the root or `be`) runs every suite with V8 coverage and writes three reports:

- a summary and a per-file table in the terminal
- `be/coverage/index.html`, which you open in a browser. Click into a file to see each line: green ran, red didn't, and yellow marks a branch that went only one way
- `be/coverage/lcov.info`, for CI and editor plugins (COV-7)

## The four numbers

| Metric | Counts | Here, it usually means |
|---|---|---|
| Statements | Each executable statement | Close to lines, but a line with two statements counts twice |
| Lines | Each line holding a statement | The number most people quote |
| Functions | Each function, arrow function and method that was called at least once | Low functions with high lines means the file was *loaded*, but its handlers never ran |
| Branches | Each way through an `if`, `? :`, `??`, `\|\|`, `&&`, `switch` case and default parameter | Always the lowest. A `?? "unknown"` fallback that never fires is a missed branch, though the line is green |

## The first baseline (2026-11-20, 118 tests)

The first run, right after the switch to Vitest, before any new test:

| | Stmts | Branch | Funcs | Lines |
|---|---|---|---|---|
| **Total** | **73.1%** | **59.9%** | **69.7%** | **75.3%** |
| `modules/cart` | 99.5 | 94.3 | 100 | 100 |
| `modules/catalog` | 98.6 | 88.3 | 100 | 99.2 |
| `modules/reservations` | 80.3 | 68.5 | 87.5 | 83.5 |
| `middleware` | 84.6 | 75.2 | 89.6 | 87.0 |
| `modules/auth` | **34.8** | **8.9** | **7.3** | 37.4 |
| `modules/admin-users` | 49.2 | 0 | 0 | 53.7 |
| `modules/email` | 42.1 | 29.5 | 46.4 | 44.2 |
| `modules/email/transports` | 38.5 | 0 | 0 | 38.5 |
| `modules/health` | 58.3 | 0 | 0 | 58.3 |
| `shared/email` (DNS check) | 20.0 | 0 | 0 | 25.8 |
| `shared/auth` | 76.8 | 64.3 | 52.9 | 83.0 |

### What the baseline said

1. **The history of the code is in the numbers.** Cart, catalog and checkout were built with their tests (M5, ITEMS_DFA) and are at 98 to 100%. Auth stage A was built in M2, before there was a test runner, and only `DELETE /auth/account` had a test. That's the roadmap's planned "retro-fit M2 tests" step, showing up as data.
2. **Functions at 7% with lines at 37% in `modules/auth`** means the routes were loaded, but almost no handler ran. Loading a CommonJS file runs its top-level lines (`require`, `function` declarations, `Router()` setup), and those count as covered. A file can show 30 to 40% lines without a single test calling it. For this reason the functions column is the first one to read.
3. **0% branches** in `admin-users`, `health` and the transports means nothing chose between paths, so no test made a decision there.
4. **`shared/email` at 20%** was expected. `EMAIL_DOMAIN_CHECK=false` in tests keeps them off the network, so the check never ran. It needed stubs, not the real DNS (see [COV-9](COV-9.md)).
5. **The total was below the planned 85% gate**, so turning on the thresholds right away would have failed. The tests came first and the gate after ([COV-5](COV-5.md)).

## After the M3 test work (same day, 224 tests)

The tests followed the AUTH_DFA section 8 table rather than the red lines:

| | Stmts | Branch | Funcs | Lines |
|---|---|---|---|---|
| **Total** | **98.1%** | **90.7%** | **99.4%** | **98.9%** |
| `modules/auth` | 98.7 | 93.3 | 100 | 99.3 |
| `modules/admin-users`, `modules/health`, `modules/email/transports` | 100 | 100 | 100 | 100 |
| `modules/email` | 96.3 | 84.1 | 100 | 96.8 |
| `modules/reservations` (with the sweeper) | 97.7 | 87.7 | 100 | 99.1 |
| `middleware` | 97.5 | 92.2 | 100 | 98.0 |
| `shared/email` | 97.5 | 96.2 | 100 | 100 |
| `shared` (the logger) | 85.7 | 61.5 | 90.9 | 89.7 |

The remaining gaps are ranked in [COV-4](COV-4.md).

## Reading notes for next time

- **Small run-to-run differences are normal.** A few tests race on purpose (two admins demoting each other, two password changes at once), and whichever side wins takes a different branch. So the branch total moves by about one branch between runs. A threshold set exactly at the current number would fail at random.
- **A filtered run (`-t`, one file) reports only what that run executed.** Compare totals only between full runs.
- **The HTML report is the one to read.** The table tells you where to look. The highlighted source tells you which condition never went the other way.
