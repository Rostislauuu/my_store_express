# DFA: Cron jobs (the worker, and a daily top item)

**Feature:** a separate `worker` process runs the store's scheduled jobs. One of them is new: once a day it picks a random item that is on sale and in stock, and makes it the store's top item. The Products page already shows a top item with a star and the word "Top" (ITEMS_DFA)
**Template:** [COAX DFA](https://coaxsoft.github.io/coax_dfa)
**Status:** partly built, 2026-11-24. Built: the worker (`src/worker.js`, `src/jobs/`), `job_runs`, `products_one_top_idx` and the `pick-top-item` job, with tests (`test/integration/worker.test.js`, `test/integration/pick-top-item.test.js`, `test/unit/cron-config.test.js`). Not built yet: `release-expired-reservations` and `flush-email-outbox` (still the API's loops), and `auth-cleanup`. Timezone, rotation and the number of top items decided on 2026-11-24; questions 3 and 5 still open (defaults in place)
**Guide references:** section 2 (`cron` package, separate worker), section 8.1 (jobs for M7), section 10.8 (CRON-1 to CRON-7), section 12 (the four "should know" items, answered in the theory file)
**Depends on:** `CART_DFA.md` (`releaseExpired`, the sweep), `AUTH_DFA.md` 4.6 (the outbox, `flushOutbox`, and what `auth-cleanup` deletes), `ITEMS_DFA.md` (`products.is_top`, `TopBadge`)

**Scope.** The worker, its job runner and scheduler, four jobs, the `job_runs` log, overlap protection, configuration, starting and stopping it locally, and the timezone rules. Moving the two loops that run inside the API today (the reservations sweep and the outbox poll) into the worker. **Not here:** the EJS dashboard that will show `job_runs` (EXP-9), and the Redis cache invalidation the top-item job will need once M6 adds a cache.

---

## How the well-known stores do it

Online stores rotate a featured item ("deal of the day", "staff pick") on a schedule, at a fixed local time, so the storefront changes without anyone editing it. The common shape is a background worker separate from the web servers, so scaling the web tier never runs a job twice, plus a run log that operations can read. `my_store` follows the same shape, smaller: one worker, a table of runs, and one featured item.

---

## Decisions at a glance

| Topic | Decision | Rejected alternative, and why |
|---|---|---|
| Where jobs run | A separate process, `be/src/worker.js`, started next to the API (`npm run dev`, a compose service). It shares `be`'s models, config and modules | Inside the API: two API replicas would run every job twice, and a slow job competes with requests |
| Scheduler | The `cron` package (`CronJob`), with `waitForCompletion: true`, so a tick that comes while the last run is still going is skipped in this process | `node-cron`: similar, but `cron` has the timezone option and overlap skipping built in. `setInterval`: no cron expressions, no wall-clock times |
| Cron expressions | Six fields (seconds first), one environment variable per job, validated when the worker starts. An invalid one stops the worker with the variable named | Hard-coded schedules: CRON-3 asks for configurable frequency |
| Timezone | Every job runs in `STORE_TIMEZONE`, an IANA name, set to `Europe/Kyiv` (decided). Daily jobs run outside 03:00 to 04:59 Kyiv time. Kyiv's clocks jump from 03:00 to 04:00 in spring and fall from 04:00 back to 03:00 in autumn, and the `cron` package (4.4.0) mishandles that window: a 03:00 job runs at 04:00 on the spring day, and a 04:xx job runs twice on the autumn day, at 03:xx and 04:xx (measured, `cron-config.test.js`) | Server local time: changes with the machine. A daily job at 03:00 or 04:30, as first planned: shifted on one change day, doubled on the other |
| Overlap across processes | A Postgres advisory lock per job (`pg_try_advisory_xact_lock`), taken by the runner before the job starts. If another process holds it, the run is recorded as `skipped` | A Redis `SET NX PX` lock (guide 8.1): Redis has no data before M6, an expired lease lets two runs overlap, and a crashed worker leaves the key until it expires. An advisory lock is released the moment its session ends |
| Correctness under overlap | Still enforced in SQL, whatever the locks do: `FOR UPDATE SKIP LOCKED` (sweep, outbox), and a partial unique index with the swap in one transaction (top item) | Trusting the lock alone: a lock is an optimisation, and the database constraint is the guarantee |
| Run log | A `job_runs` row per run: job, trigger, status, start, finish, duration, items processed, error, details. Written with the database clock | Log lines only: can't be queried or shown on the dashboard. A row per job with "last run": loses history |
| The outbox | The API keeps its flush right after each commit (emails go out at once). Its 5-second poll moves to the worker as `flush-email-outbox`, every minute, as the backstop | Moving everything to the worker: a password-reset email would wait up to a minute |
| The reservations sweep | Moves to the worker as `release-expired-reservations`, every minute. The API loop is removed | Keeping both: two owners of one schedule. Correctness never depended on it, because "Buy" checks `expires_at` itself (CART_DFA) |
| Top item, how many | Exactly one at a time (decided), or none when nothing qualifies. A partial unique index makes a second one impossible, and the job clears the old one before setting the new one, in one transaction | Several featured items: the badge then means less, and nothing in the UI needs more than one (question 4) |
| Top item, who qualifies | `active`, in stock (`on_hand > reserved`), and not the current top item, so the pick always changes when there's another candidate. Picked with `ORDER BY random() LIMIT 1` | Including sold-out items: customers would be sent to something they can't buy. Weighted picks (by sales): more rules than the request asks for |
| Top item, when | Daily at 00:00 Kyiv time (`CRON_PICK_TOP_ITEM`, decided). Midnight is never skipped or repeated in Kyiv | On every request: the badge would flicker between page loads |
| "Ros test item" | Loses its fixed top place at the first run. From then on, the job decides | Pinning it: question 3 |
| Missed runs | A job that was due while the worker was down isn't caught up. Every job is safe to run late or early, and `npm run job -- <name>` runs one by hand | Catch-up on start: four jobs, four sets of rules, for a problem a manual run solves |
| Stopping | On `SIGTERM` the worker stops every schedule, waits up to 25 seconds for running jobs, then closes the database pool. A second `SIGTERM` exits at once | Exiting at once: a run is cut off, and its `job_runs` row stays `running` |

---

## 1. Feature Description

### 1.1 Why?

The store already does background work, but in the wrong place. Expired holds are swept, and queued emails are polled, by intervals inside the API process. With two API replicas both would run, and neither can be configured with a schedule, started alone, or seen in a log. Data that grows forever (ended sessions, used tokens, old audit rows) is never cleaned up. And the Products page can show a top item, but only one set by hand in SQL.

### 1.2 Goal

- One worker process owns every scheduled job, configured by cron expressions in the environment.
- Each run is recorded with its outcome, duration and count, and can be started by hand.
- Two workers, or a slow run meeting the next tick, never do the same work twice.
- A new top item is picked every day, at a fixed store time, without anyone touching the database.

### 1.3 Jobs

| Job | Default schedule (`STORE_TIMEZONE`) | Variable | What it does | Items counted |
|---|---|---|---|---|
| `release-expired-reservations` | Every minute, at second 0 (`0 * * * * *`) | `CRON_RELEASE_EXPIRED_RESERVATIONS` | Calls `reservations.releaseExpired()`: pending holds past `expires_at` become `expired`, and their units return to stock (CART_DFA) | Holds released |
| `flush-email-outbox` | Every minute, at second 30 (`30 * * * * *`) | `CRON_FLUSH_EMAIL_OUTBOX` | Calls `email.flushOutbox()`: sends every due row, with its backoff and lease (AUTH_DFA 4.6). The backstop for the API's flush after each commit | Emails sent (failures in `details`) |
| `auth-cleanup` | Daily at 05:30 (`0 30 5 * * *`) | `CRON_AUTH_CLEANUP` | Deletes sessions 30 days after they ended, used or expired `auth_tokens` after 7 days, `audit_events` after one year (AUTH_DFA 4.6), and `job_runs` after 30 days | Rows deleted, per table in `details` |
| `pick-top-item` | Daily at 00:00 (`0 0 0 * * *`) | `CRON_PICK_TOP_ITEM` | Picks the new top item (1.4) | 1 when it changed, 0 when nothing qualified |

The two every-minute jobs are 30 seconds apart, so they don't compete for the pool at the same moment.

### 1.4 Picking the top item

1. Take the job's advisory lock (every job does, in the runner).
2. In one transaction, which first takes a second, transaction-level advisory lock so concurrent calls of `pickTopItem` queue even outside the runner (with no top item there's no row for `FOR UPDATE` to lock; found by a test of three picks at once), choose a random candidate: `status = 'active'`, `on_hand > reserved`, `is_top = false`.
3. If there's one, move the badge in two statements: `UPDATE products SET is_top = false, updated_at = now() WHERE is_top`, then `UPDATE products SET is_top = true, updated_at = now() WHERE id = :chosen`. Two, not one `SET is_top = (id = :chosen)`, because Postgres checks a unique index row by row: one statement touching the new row before the old one would hit `products_one_top_idx`. Both run in one transaction, so other sessions only ever see the old top item or the new one, never two and never none.
4. Record a `top_item_changed` audit row with `{ productId, previousProductId }` and no actor (the system did it).
5. If nothing qualifies (the only active item in stock is already the top item, or nothing is in stock), nothing changes. The run is `succeeded` with 0 items and `details.reason` says why.

**The badge can go stale between runs.** If the top item sells out or is discontinued during the day, it keeps the badge until the next run. The edit DFA's discontinue action clears `is_top` in the same transaction (Decisions that change other documents), so a discontinued item never carries it. Selling out is left alone: the card already says "Out of stock", and the next run moves the badge.

### 1.5 States of a run

| Status | Meaning |
|---|---|
| `running` | Started, not finished. Left behind only if the worker died mid-run, and shown that way on purpose |
| `succeeded` | Finished. `items` and `details` say what it did, including "nothing to do" |
| `skipped` | Not started: another process held this job's lock |
| `failed` | Threw. `error` holds the message (never a stack with data in it). The next tick is the retry |

`trigger` is `schedule` or `manual` (`npm run job`).

### 1.6 Challenges / Risks

| Risk | Handling |
|---|---|
| Two workers running at once (a deploy overlap, a second terminal) | The advisory lock: the second run is `skipped`. If both ran anyway, the SQL still allows only one result (`SKIP LOCKED`, the unique index). Tested with two runs at once |
| A slow run meets its next tick | `waitForCompletion` skips the tick in the same process; the lock covers other processes |
| A daily job on a DST day | Daily jobs sit outside 03:00 to 04:59 Kyiv time. `cron-config.test.js` computes the next runs across both 2026 change days with the package itself: 00:00 and 05:30 run once a day at their local time; 03:00 slides to 04:00 in spring; 04:30 runs at 03:30 and again at 04:30 in autumn. Midnight is safe in Kyiv; a zone that changes its clocks at midnight (Chile, for one) would need `pick-top-item` moved off 00:00 |
| The worker isn't running in development | `npm run dev` starts it with the API and the front end. Holds still can't be bought after they expire, because checkout checks the time itself; emails still go out right after each commit |
| Postgres is down | Every run fails with a `ConnectionError`, and no `job_runs` row can be written. The runner logs the outage once, not every minute, and logs again when the database is back, as the API's loops do today |
| `job_runs` growing | Two rows a minute is about 3,000 a day. `auth-cleanup` deletes rows after 30 days, and the table has an index on `(job, started_at)` |
| Clocks | `started_at`, `finished_at` and every comparison use Postgres's clock (`now()`, `clock_timestamp()`), never Node's (the rule in CLAUDE.md). Duration is computed in SQL |
| A secret in an error message | `error` stores the message only, cut to 2,000 characters. Stacks go to the log |

---

## 2. Non-Functional Requirements

| Attribute | Requirement |
|---|---|
| **Reliability** | Each job is safe to run twice, late or by hand. At most one top item ever, enforced by an index. No job holds a transaction open across a network call (the outbox claim commits before sending) |
| **Performance** | The every-minute jobs take one indexed query when there's nothing to do (`reservations_pending_expires_at_idx`, the outbox's due index). `pick-top-item` sorts the candidates by `random()`: a full scan of active products, fine up to tens of thousands of rows. Past that, `TABLESAMPLE` or a random offset over an index (noted, not built) |
| **Security** | The worker has no HTTP port. It reads the same `.env` and refuses to start without valid cron expressions and a known timezone. `job_runs.error` stores messages only |
| **Scalability** | The API can run any number of replicas: none of them schedules anything. More than one worker is safe (locks plus SQL), though one is all the store needs |
| **Usability** | Starting, stopping and running a job by hand are one command each (4.6). Log lines name the job, the run id and the duration |
| **Maintainability** | A job is one file exporting `{ name, schedule, run }`. `run()` calls a module's public function and returns `{ items, details }`. The runner does the locking and logging, so a new job adds no plumbing |
| **Observability** | `job_runs` answers "did it run, how long did it take, what did it do, why did it fail". A failed run logs the error with its run id. The EJS dashboard (EXP-9) reads the table later |

**Not affected:** the API's routes and responses, auth, the cart rules, and the front end, which already shows `isTop`.

---

## 3. Sequence Diagrams

### 3.1 A scheduled run

```mermaid
sequenceDiagram
    participant C as CronJob (cron)
    participant R as runner.runJob
    participant DB as PostgreSQL
    participant J as job.run()

    C->>R: tick (pick-top-item, trigger=schedule)
    R->>DB: INSERT job_runs (status 'running') RETURNING id
    R->>DB: BEGIN; SELECT pg_try_advisory_xact_lock(:key)
    alt lock taken
        R->>J: run()
        J->>DB: the job's own queries and transactions
        J-->>R: { items, details }
        R->>DB: UPDATE job_runs SET status 'succeeded', items, details, finished_at, duration_ms
        R->>DB: COMMIT (releases the lock)
    else another process holds it
        R->>DB: UPDATE job_runs SET status 'skipped'
        R->>DB: COMMIT
    end
```

The lock is held by a transaction that does nothing else, on its own pool connection. The job's queries run on other connections, so a job can still commit in steps (the sweep releases one hold per transaction) and never keeps its own transaction open for the whole run.

### 3.2 `pick-top-item`

```mermaid
sequenceDiagram
    participant J as pick-top-item
    participant S as catalog.pickTopItem
    participant DB as PostgreSQL

    J->>S: pickTopItem()
    S->>DB: BEGIN
    S->>DB: SELECT pg_advisory_xact_lock(catalog:pick-top-item)
    S->>DB: SELECT id FROM products WHERE is_top
    S->>DB: SELECT id FROM products WHERE status='active' AND on_hand > reserved AND NOT is_top ORDER BY random() LIMIT 1
    alt a candidate
        S->>DB: UPDATE products SET is_top = false WHERE is_top
        S->>DB: UPDATE products SET is_top = true WHERE id = :chosen
        S->>DB: INSERT audit_events (top_item_changed, { productId, previousProductId })
        S->>DB: COMMIT
        S-->>J: { items: 1, details: { productId, previousProductId } }
    else none
        S->>DB: ROLLBACK
        S-->>J: { items: 0, details: { reason: "no_candidate" } }
    end
```

### 3.3 Two workers at the same moment

```mermaid
sequenceDiagram
    participant W1 as worker 1
    participant W2 as worker 2
    participant DB as PostgreSQL

    W1->>DB: pg_try_advisory_xact_lock(pick-top-item) → true
    W2->>DB: pg_try_advisory_xact_lock(pick-top-item) → false
    W2->>DB: job_runs: skipped
    W1->>DB: pick, UPDATE, COMMIT
    W1->>DB: job_runs: succeeded
```

### 3.4 Stopping

```mermaid
sequenceDiagram
    participant OS as Docker / terminal
    participant W as worker.js
    participant S as scheduler
    participant R as running jobs

    OS->>W: SIGTERM
    W->>S: stop every CronJob (no new ticks)
    W->>R: wait for runs in progress (at most 25 s)
    R-->>W: finished (rows written)
    W->>W: close the Sequelize pool, exit 0
    Note over W: A second SIGTERM, or the 25 s passing, exits 1 at once
```

### 3.5 Running a job by hand

```mermaid
sequenceDiagram
    actor Dev
    participant CLI as scripts/run-job.js
    participant R as runner.runJob
    participant DB as PostgreSQL

    Dev->>CLI: npm run job -w be -- pick-top-item
    CLI->>R: runJob(job, { trigger: 'manual' })
    R->>DB: lock, run, job_runs row (as in 3.1)
    R-->>CLI: the job_runs row
    CLI-->>Dev: prints status, items, duration, details. Exit 0, or 1 when failed or skipped
```

---

## 4. Actions

### 4.1 `be`: data layer

| File | Contents |
|---|---|
| `db/migrations/…-create-job-runs.js` | The `job_runs` table (section 6). Raw SQL in a transaction |
| `db/migrations/…-add-one-top-item-index.js` | `CREATE UNIQUE INDEX products_one_top_idx ON products ((true)) WHERE is_top`. Fails if two rows are already top: the migration first runs `SELECT count(*) … WHERE is_top` and throws a clear message if it's more than one |
| `src/models/job-run.js` | `JobRun`, read-only for the app apart from the runner. Statuses and triggers as constants |
| `src/modules/audit/audit.service.js` | Adds `top_item_changed` to `AUDIT_TYPES` |

### 4.2 `be`: the worker (`src/jobs/`, `src/worker.js`)

| File | Contents |
|---|---|
| `src/config/cron.js` | Reads `CRON_ENABLED`, `STORE_TIMEZONE` and the four `CRON_*` expressions from `env.js`. Validates each expression with the `cron` package's validator and the timezone with `Intl.supportedValuesOf("timeZone")`. Throws naming the variable |
| `src/jobs/runner.js` | `runJob(job, { trigger })`: inserts the `running` row, takes `pg_try_advisory_xact_lock(hashtextextended('job:' \|\| name, 0))` in its own transaction, runs the job, writes the outcome with `clock_timestamp()` and the duration in SQL, and returns the row. Logs a `ConnectionError` once per outage. Exported for the CLI and tests |
| `src/jobs/scheduler.js` | `startScheduler(jobs)`: one `CronJob.from({ cronTime, onTick, timeZone, waitForCompletion: true, start: true })` per job. `stopScheduler()`: stops every job and resolves once the runs in progress finish, or rejects after the timeout |
| `src/jobs/index.js` | The registry: `[releaseExpiredReservations, flushEmailOutbox, authCleanup, pickTopItem]`, and `findJob(name)` |
| `src/jobs/release-expired-reservations.job.js` | `run()`: `reservations.releaseExpired()` → `{ items: released }` |
| `src/jobs/flush-email-outbox.job.js` | `run()`: `email.flushOutbox()` → `{ items: sent, details: { failed } }` |
| `src/jobs/auth-cleanup.job.js` | `run()`: `auth.cleanupAuthData()` and the `job_runs` retention delete → `{ items: total, details: { sessions, authTokens, auditEvents, jobRuns } }` |
| `src/jobs/pick-top-item.job.js` | `run()`: `catalog.pickTopItem()` → `{ items, details }` |
| `src/worker.js` | The second entry point next to `server.js`. Checks the env, connects to Postgres (waiting and retrying like the API), and starts the scheduler if `CRON_ENABLED`. Handles `SIGTERM` and `SIGINT` (3.4). Logs the schedule of each job on start, with its next run time in the store timezone |
| `src/jobs/cli.js`, `scripts/run-job.js` | `npm run job -w be -- <name>` (or `npm run job -- <name>` from the root): finds the job (unknown name → the list of names, exit 2), runs it once with `trigger: 'manual'`, prints the row, closes the pool, exits 0, or 1 when the run failed or was skipped |

Imports run one way: `worker` → `jobs` → `modules` (through each module's `index.js`) → `models` and `shared`. Nothing imports `jobs` but `worker.js`, the CLI and the tests.

### 4.3 `be`: module changes

| Module | Change |
|---|---|
| `catalog` | `pickTopItem()` in `catalog.service.js`, exported from `index.js` (3.2) |
| `auth` | `cleanupAuthData()`: the three deletes from AUTH_DFA 4.6, each by its indexed time column, in one transaction, returning the counts |
| `email` | `startOutboxPoller` and `stopOutboxPoller` are removed, with `EMAIL_OUTBOX_POLL_MS`. The flush after each commit stays, behind a new switch, `EMAIL_FLUSH_AFTER_COMMIT` (default on; off in tests, as the poll is today). `flushOutbox` is unchanged |
| `reservations` | `reservations.sweeper.js` is removed, with `RESERVATION_SWEEP_MS`. `releaseExpired` is unchanged |
| `server.js` | No longer starts a poller or a sweeper |

### 4.4 Configuration and running it

| Where | Change |
|---|---|
| `be/package.json` | Dependency `cron`. Scripts: `worker` (`node src/worker.js`), `dev:worker` (`node --watch src/worker.js`, root `.env`), `job` (`node scripts/run-job.js`) |
| Root `package.json` | `dev` runs three processes: `be`, `worker`, `fe`. `dev:worker` forwards to `be` |
| `docker-compose.yml` | A `worker` service in the `api` profile, built from `be/Dockerfile` (`dev` target), with the command `node --watch src/worker.js`, the same environment as `be`, no ports, and `depends_on` Postgres healthy |
| `.env.example` | `CRON_ENABLED=true`, `STORE_TIMEZONE=Europe/Kyiv`, the four `CRON_*` lines with their defaults and a comment on the six fields. `EMAIL_OUTBOX_POLL_MS` and `RESERVATION_SWEEP_MS` removed |
| `CLAUDE.md` | The commands, the worker in the architecture list, and the jobs folder |

### 4.5 `fe`

No change. `TopBadge` already shows `isTop` on the product card, the product page and the staff Items table, and the catalog's 60-second `staleTime` means a new top item appears within a minute of the run.

### 4.6 Starting, stopping and testing it locally (CRON-4)

| Task | Command |
|---|---|
| Run everything | `npm run dev` (API, worker, front end) |
| Run the worker alone | `npm run dev:worker` |
| Turn scheduling off but keep the process | `CRON_ENABLED=false npm run dev:worker` |
| Run one job now | `npm run job -w be -- pick-top-item` |
| Run a job every 10 seconds to watch it | `CRON_PICK_TOP_ITEM="*/10 * * * * *" npm run dev:worker` |
| Run a job from the repo root | `npm run job -- pick-top-item` |
| See what ran | `SELECT job, status, items, duration_ms, started_at FROM job_runs ORDER BY id DESC LIMIT 20;` |
| Stop | Ctrl+C or `docker compose stop worker` (sends `SIGTERM`, 3.4) |

---

## 5. C4 Diagrams

- **Container:** `cart-c4-container.puml` changes when this DFA is approved (Decisions that change other documents). The worker gains `pick-top-item` and `auth-cleanup`, its lock moves from Redis to Postgres, and `be` no longer sweeps holds or polls the outbox.
- **Component:** the inside of the worker, in `cron-c4-component.puml`.
- **Context:** unchanged, since no new person or outside system takes part.

---

## 6. Database Structure

### New

```dbml
Table job_runs {
  id          bigint      [pk, increment, note: 'Identity']
  job         varchar(64) [not null, note: 'A registry name, e.g. pick-top-item']
  trigger     varchar(16) [not null, note: 'CHECK IN (schedule, manual)']
  status      varchar(16) [not null, default: 'running', note: 'CHECK IN (running, succeeded, skipped, failed)']
  started_at  timestamptz [not null, default: `now()`]
  finished_at timestamptz [note: 'NULL while running. CHECK (status = running) = (finished_at IS NULL)']
  duration_ms integer     [note: 'Computed in SQL from the two times. CHECK >= 0']
  items       integer     [note: 'What the job counted (1.3). CHECK >= 0']
  details     jsonb       [not null, default: '{}', note: 'Per job: counts per table, the chosen product, a reason']
  error       varchar(2000) [note: 'The message only. CHECK (status = failed) = (error IS NOT NULL)']

  indexes {
    (job, started_at) [name: 'job_runs_job_started_at_idx', note: 'started_at DESC. The latest runs of one job; the retention delete']
  }
}
```

- **The `CHECK`s tie the columns to the status,** so a finished run without a finish time, or a failure without an error, can't be stored.
- **No foreign keys.** A run isn't owned by anything, and the product a run picked is in `details` and in the audit row, not referenced, because a run log must never block deleting what it mentions.

### Changed

```dbml
Table products {
  indexes {
    `(true)` [unique, name: 'products_one_top_idx', note: 'New. WHERE is_top: at most one top item']
  }
}
```

A partial unique index on a constant: every row where `is_top` is true has the same key, so a second one is a duplicate. This is the database's guarantee of "one top item", whatever code or SQL runs.

### Removed

None. The two environment variables in 4.3 go, but no column or table.

---

## 7. API Documentation

**No endpoint is added or changed.** The jobs have no HTTP surface. The worker listens on no port, and runs are started by the schedule or by `npm run job`. The only change an API client sees is data: `isTop` (already in every product response) moves to a different product once a day.

A read endpoint for `job_runs` is left to the EJS dashboard (EXP-9), which is served by `be` behind `requireRole("staff")`. Adding a JSON endpoint now would mean two ways to read the same table.

---

## 8. Test Coverage Requirements

Baseline: 98.1 / 90.7 / 99.4 / 98.9 (statements, branches, functions, lines), from `.docs/evidence/COV-3.md`. The gate (85 / 80) must still pass, and every new file must be covered by its own tests, not only by the totals. Tests use the real test database (row locks and advisory locks need Postgres), and fake only `Date` where a test is about time.

| Area | Cases | Tags |
|---|---|---|
| Config | Valid defaults load. An invalid expression, a five-field expression where six are expected, an unknown timezone → the error names the variable. `CRON_ENABLED=false` starts no `CronJob` | `[CRON-3]` |
| Runner | A run writes `running`, then `succeeded` with `items`, `details`, `finished_at` and `duration_ms`. A throwing job → `failed` with the message, not the stack. Two `runJob` calls for one job at once → one `succeeded`, one `skipped`. Different jobs at once both run. A `ConnectionError` is logged once over several failing runs | `[CRON-5]` `[CRON-6]` |
| Scheduler | With a fake `Date` and a seconds-level expression, the job runs on each tick. A slow run and the next tick: the tick is skipped (`waitForCompletion`). `stopScheduler()` waits for a run in progress, and rejects after the timeout | `[CRON-1]` `[CRON-2]` `[CRON-4]` |
| DST | For `Europe/Kyiv` (and `America/New_York`), the next runs across the 2026 change days, computed by the package: `0 0 0 * * *` and `0 30 5 * * *` run once a day at their local time, with the UTC instant moving an hour. `0 0 3 * * *` runs at 04:00 on the spring day, and `0 30 4 * * *` runs twice on the autumn day (03:30 and 04:30): why daily jobs avoid 03:00 to 04:59 | `[CRON-7]` |
| `pick-top-item` | With several candidates, exactly one product is top afterwards, it's a candidate, and it isn't the previous one. Discontinued, sold-out (`on_hand = reserved`) and current-top items are never chosen. No candidate → nothing changes, `items: 0`, `reason`. One audit row with both ids. Two runs at once → one top item, one `skipped` run. Over 50 runs with 3 candidates, each is chosen at least once (the pick is random, not fixed) | `[CRON-2]` |
| `products_one_top_idx` | Setting a second product's `is_top` → unique violation. A reader in another session during a pick sees exactly one top item (the old one), then exactly one after the commit (the new one). The migration refuses a database that already has two | `[SEQ-19]` |
| `auth-cleanup` | Deletes sessions ended over 30 days ago and keeps newer ones; the same at the 7-day and one-year edges for tokens and audit rows, and 30 days for `job_runs`. Counts per table in `details` | `[CRON-2]` |
| Existing jobs | `release-expired-reservations` and `flush-email-outbox` through the runner: the counts land in `job_runs`. The race tests for the sweep (two at once release each hold once) stay as they are | `[CART-8]` |
| CLI | `run-job` with a known name exits 0 and prints the row. An unknown name lists the jobs and exits 2. A failing job exits 1 | `[CRON-4]` |
| API without its loops | The API starts no interval. An email is still sent right after the commit that queues it | `[AUTH]` |

---

## Decisions that change other documents

These are updated when this DFA is approved.

| Document said | This DFA | Why |
|---|---|---|
| Guide 8.1: three jobs | Four, with `pick-top-item` | The request |
| Guide 8.1: `flush-email-outbox` every minute as the only sender | Every minute, as a backstop to the API's flush after each commit | Emails stay instant |
| Guide 8.1, AUTH_DFA 4.6: `auth-cleanup` at 03:00 store time | 05:30 | On Kyiv's change days the package moves 03:00 to 04:00 and runs 04:xx twice (1.6) |
| Guide 8.1 and 10.8 (CRON-6): an in-process flag and a Redis `SET NX PX` lock | `waitForCompletion` and a Postgres advisory lock, with the SQL guarantees unchanged | No Redis dependency before M6; released when the worker dies (Decisions at a glance) |
| `cart-c4-container.puml`: `worker → redis: job locks`, `be` sweeps and sends until M7 | `worker → db: advisory locks`; `be` sends right after commit only | As above |
| ITEMS_DFA 6: `is_top` set in SQL until the edit DFA | Set daily by `pick-top-item`; at most one, by index | The request |
| ITEMS_DFA (the edit DFA, not written yet) | Discontinuing an item clears its `is_top` in the same transaction | A discontinued item mustn't carry the badge (1.4) |
| CLAUDE.md: `npm run dev` runs `be` and `fe` | It runs `be`, `worker` and `fe`; `npm run job` added | The worker is part of the app |

---

## Out of scope

The EJS dashboard showing `job_runs` (EXP-9). Clearing the Redis catalog cache after a pick (M6 adds the cache, and its DFA adds the invalidation). Alerts on failed runs. Catching up missed runs. Staff choosing the top item by hand, or pinning one (question 3). Several top items, or a "top" section or sort order on the Products page. Distributed scheduling across several workers beyond "safe to run twice".

---

## Questions for the reviewer

Answered on 2026-11-24:

1. **Store timezone:** `Europe/Kyiv`.
2. **How often to rotate:** daily, at 00:00 Kyiv time.
4. **One top item:** yes, exactly one. `products_one_top_idx` stays.

Still open, with the default the design uses until someone decides:

3. **"Ros test item".** Should it stay pinned as the top item, instead of rotating? Default: it rotates like any other item. Pinning would need a `pinned` flag that the job respects, and someone to set it.
5. **Pictures.** Should only items with a picture qualify, so the starred card never shows the placeholder? Default: a picture isn't required. Requiring one adds `EXISTS (SELECT 1 FROM product_images …)` to the candidate query.
