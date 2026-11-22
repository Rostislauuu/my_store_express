# COV-10: debugging incorrectly reported coverage

**Card item:** debug situations where coverage is incorrectly reported.

Three situations were reproduced on 2026-11-20 with `be/vitest.config.mjs`.

## 1. Untested files missing from the report

Without `coverage.include`, Vitest reports only the files the tests loaded. A file no test imports doesn't count as 0%. It doesn't appear at all, so the total looks better than it is.

Same tests (`test/unit`, 4 files) both times, measured with and without `include: ["src/**/*.js"]`. The run without it used a temporary config with that key removed.

| Config | Files in the report | Stmts | Branch | Funcs | Lines |
|---|---|---|---|---|---|
| With `include` (the repo's config) | 80 | 12.4% (204/1648) | 9.5% (60/633) | 10.9% (38/350) | 12.4% (184/1483) |
| Without `include` | 13 | **87.6%** (204/233) | 63.8% (60/94) | 69.1% (38/55) | **89.3%** (184/206) |

The covered counts are the same (204 statements). Only the denominator changes, from 1,648 statements to 233. Without `include`, the unit tests alone would pass the 85% line and statement thresholds while covering an eighth of the code.

**How to spot it:** compare the file count in the report with `find src -name '*.js' | wc -l`. Also watch for a total that jumps when you run fewer tests.

**Fix in this repo:** `coverage.include: ["src/**/*.js"]`. Exclusions are listed explicitly next to it (`server.js`, `config/**`, `modules/docs/**`), so leaving a file out is a decision someone can read.

## 2. Code that ran in a child process

`test/global-setup.mjs` runs every migration before each test run, through `npx sequelize-cli db:migrate` in a child process. Including the migrations in the report anyway gives:

| `--coverage.include=db/migrations/*.js` | Stmts | Funcs | Lines |
|---|---|---|---|
| All 12 migrations | 0% | 0% | 0% |

The migrations certainly ran (the tests need their tables), but V8 coverage is collected only from Vitest's own worker processes. Code in a child process, such as a CLI, `child_process.exec` or a spawned worker, reports 0%. Branches show 100% only because there are none to miss.

**How to spot it:** a file you know ran shows 0%, or appears only when you add it to `include`.

**Options:** run that code in-process from the test, or pass `NODE_V8_COVERAGE` to the child and merge its output. Here the migrations are left out of the report on purpose (COV-6). They're tested by the M1 check of "migrate, undo all, migrate again" on an empty database, not by line coverage.

## 3. Coverage that stays the same when the code breaks

See [COV-8](COV-8.md): removing `FOR UPDATE` from the checkout's SQL changed no coverage number, because the lock is text inside a string. Coverage measures JavaScript that ran, not SQL, configuration, or the order things happened in.

## Also seen while setting this up

- **Isolation.** With `fileParallelism: false` and `pool: "forks"`, each test file has its own process, and V8 merges their reports. A run filtered with `-t` reports only the tests that ran, so per-file numbers from a filtered run aren't the suite's numbers.
- **Stubs.** In a file whose dependency is stubbed, the stubbed module shows only its load-time lines. See [COV-9](COV-9.md).
