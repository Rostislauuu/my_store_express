# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project

`my_store` is a small e-commerce store whose core feature is a shopping cart with stock awareness. It's an npm-workspaces monorepo with `fe` (React + TypeScript) and `be` (Express 5 API, plain JavaScript, CommonJS).

Requirements, the roadmap and the progress tracker are in `.docs/IMPLEMENTATION_GUIDE.md`. Read the relevant section before building a feature, and keep it updated when a decision changes.

The front end runs on port 3000 and the API on port 8000 (`API_PORT`), both on the host. Postgres (5432) and Redis (6379) run in Docker, which you start yourself. Compose publishes every port on `127.0.0.1` only: Redis has no password, and the local Postgres password is a known default.

## Commands

Requires Node 22.12 or newer. If `node -v` is older, prefix commands with `PATH="/usr/local/bin:$PATH"`, where Node 22 is installed on this machine.

Run from the repo root:

```bash
npm run dev       # be, worker and fe together on the host (concurrently); the usual way to work
npm run dev:fe    # front end only, http://localhost:3000 (strict port, fails if taken)
npm run dev:be    # be only, http://localhost:8000, restarts on change, loads the root .env
npm run dev:worker  # the worker only (scheduled jobs, CRON_DFA); CRON_ENABLED=false schedules nothing
npm run job -- pick-top-item  # run one worker job now, logged in job_runs like a scheduled run
npm run build     # fe: type-checks with tsc -b, then builds
npm run lint      # oxlint in every workspace
npm test          # be: Vitest against my_store_test (created and migrated automatically; Docker must be up)
npm run test:race # be: only the checkout race suite (the CART-11 PoC)
npm run coverage  # be: every suite with V8 coverage; fails below 85% lines/statements/functions or 80% branches
npm run db:migrate     # sequelize-cli migrations (be/db/migrations), reads the root .env
npm run db:seed        # admin, staff, two customers, and demo products and carts that show every cart line state
npm run db:reset       # undo all, migrate, seed
npm run openapi:export -w be   # write be/openapi.json from the route JSDoc (no server needed)
npm run cache:clear -w be      # invalidate the Redis catalog cache (after seeding or SQL by hand)
npm run email:test -w be -- you@example.com [--template welcome|cart-changed]  # one email through EMAIL_TRANSPORT (MAIL-3)
npm run bench -w be -- --label x [--cold]   # catalog latency and load against a running API (REDIS_DFA)
npm run bench:seed -w be -- [count|--remove]  # the fixed 20k-product benchmark set; remove it afterwards
npm run bench:redis -w be      # REDIS-2: the same page from Redis and from Postgres
npm run redis:demo -w be -- eviction|oom    # REDIS-4/7: squeezes Redis memory for a minute, then restores it
docker compose up -d   # postgres and redis only; started by hand, not by npm run dev
docker compose --profile api up -d   # also the be and worker containers (stop npm run dev first: same port, same jobs)
```

- Day-to-day: start Docker yourself (`docker compose up -d`), then `npm run dev`, which runs `be`, the worker and `fe` together. The worker runs the cron jobs (`.docs/CRON_DFA.md`) in `STORE_TIMEZONE` (Europe/Kyiv); schedules are six-field expressions in `CRON_*` variables, and daily jobs avoid 03:00 to 04:59 Kyiv time (the `cron` package mishandles that window on DST days). The preview launch config (`.claude/launch.json`) has separate `fe` and `be` entries. If Postgres isn't up yet, `be` still starts: database-backed requests answer `503 SERVICE_UNAVAILABLE`, `/health` says `degraded`, and it connects as soon as Postgres is reachable. Redis is optional: without it the catalog answers from Postgres (`X-Cache: BYPASS`) and `/health` says `cache: down` with `200`.
- The staff dashboard is an EJS page served by `be` at `http://localhost:8000/staff/dashboard` (staff session from `fe`, views in `be/views/`): cache and Redis stats, job runs, stock and sales reports.
- The API listens on `API_PORT` (falling back to `PORT`), because tools that start both apps set `PORT` for the front end.
- There's one lockfile, at the root. Add packages with `npm install -w fe <package>` or `-w be`, never from inside a workspace folder.
- Env: copy `.env.example` to `.env` at the root. Compose and `dev:be` both read it, and `be/.sequelizerc` loads it for the CLI. Nothing reads `process.env` outside `be/src/config/env.js`. The API refuses to start without a 32-byte `JWT_SECRET`.
- Migrations inside Docker: `docker compose exec be npm run db:migrate`. After changing `be/package.json`, rebuild with `docker compose build be`.
- `be/Dockerfile` builds from the repo root (`docker build -f be/Dockerfile .`) because the lockfile is there. Targets: `dev` and `prod`.
- `be` tests use Vitest and Supertest (`be/vitest.config.mjs`, `be/test/`): `unit/`, `integration/` (HTTP through `createApp()`), `race/` (real concurrency, pool of 60), with Faker factories in `test/factories/` (seeded; `FAKER_SEED` to vary) and helpers in `test/helpers/` (`as(user)`, `session(res)` for a real cookie session, `queuedEmails`/`tokenFromEmail`, `resetIpRateLimits`). Tag test titles with requirement IDs (`[TEST-6.2]`, `[AUTH]`); every status in a DFA's API section gets a test. Coverage reports go to `be/coverage/` (HTML and `lcov.info`); the gate's numbers and the evidence notes are in `.docs/evidence/COV-*.md`. They need Postgres, never a mock: the point is row locks. They also use Redis database 15 (`TEST_REDIS_URL` to change it), flushed with the tables; the whole suite runs with the catalog cache on, so a test that inserts products with a factory after a list request calls `invalidateCatalog()`. Tables are truncated before each test, so files run one at a time (`fileParallelism: false`), each in its own process. The test files are CommonJS, and Vitest can't be `require()`d, so `describe`, `it`, `expect` and `vi` are globals (`globals: true`); assertions use Chai style (`expect(x).to.equal(y)`). `vi.mock` doesn't intercept `require()`, so stub with `vi.spyOn` on an object that's looked up at call time (a model, `sequelize`, `logger`, `Resolver.prototype`); for a function a module destructured at load, replace it before that module is first required (see `background-jobs.test.js`). Fake only what a test is about (`vi.useFakeTimers({ toFake: ["Date"] })` or `["setInterval", "clearInterval"]`), so the after-commit `setImmediate` flush and real-time waits keep working, and restore with `vi.useRealTimers()` in `afterEach`. `test/global-setup.mjs` creates and migrates the database once, and `test/setup.js` sets the env in each file's process. `fe` has no test runner yet; the guide plans Vitest, React Testing Library and MSW, and Playwright for one end-to-end race.
- Two lint warnings in `components/ui/badge` and `components/ui/button` come from generated shadcn code and are expected.

## Front-end architecture

`main.tsx` renders `App`, which wraps `RouterProvider` in `Providers` (React Query). Under `fe/src/`:

- `app/` — top-level wiring only: providers, the route table and route loaders (`app/loaders.ts`)
- `layouts/<name>/` — every layout, one folder each: `main-layout` (header shell for every route), `private-layout` (wraps every private route), `auth-layout` (centred card the auth pages render in), `token-result-layout`
- `api/` — `apiClient` (Axios) and API calls
- `pages/<page>/` — one folder per route, holding only `<page>-page.tsx` and its `index.ts` (`pages/login/login-page.tsx`)
- `components/<page>/` — components that belong to one page, one folder each (`components/login/login-form/`)
- `components/<layout>/` — components that belong to one layout (`components/main-layout/account-menu/`)
- `components/guards/` — components the route guards render (`access-denied`)
- `components/<name>/` — reusable composed components such as `form-input`
- `components/ui/` — shadcn elements
- `shared/` — helpers such as `Money` and `QueryState`, and non-component code such as `shared/auth/` (validation, `safeRedirect`)

Imports run one way: `app` → `pages` → `layouts` → `components` and `shared`. Nothing imports `app`, components never import layouts or pages, and pages never import each other. Imports that leave their own folder use the `@/` alias.

### Component folders

Every component gets its own kebab-case folder containing `<name>.tsx` and an `index.ts` with `export * from "./<name>"`, so imports stay short (`@/components/ui/button`).

`npx shadcn@latest add <name>` (run from `fe/`) writes flat files instead. After adding, move each new file into its folder with an `index.ts`, and delete any flat duplicates it re-creates for dependencies, because a flat `button.tsx` takes priority over the `button/` folder on import. Use `--overwrite` if it stops at a prompt, then check that the duplicates can be removed.

### UI rules

- Use Tailwind utilities and the theme tokens only. The palette is light (pastel lavender `primary` with dark text, mint `secondary`, peach `accent`) and is set in the `:root` tokens of `src/index.css`, the only CSS file. Keep new colours light, and keep `components/ui/` code as generated. Because `primary` is light, use `text-primary-foreground`, not `text-primary`, for text on white.
- Clickable things (buttons, links, menu and select items) get a pointer cursor from one unlayered rule at the end of `src/index.css`. Don't add `cursor-pointer` per component.
- Every data view handles loading, empty and error states through `QueryState`.
- Status is never shown by colour alone, and pages must work at phone width.

### Data and API

- The front end calls the API cross-origin on purpose. Don't add a Vite proxy, because real CORS is part of what's being practised.
- The session JWT lives in an `httpOnly` cookie, never `localStorage`. `apiClient` sends credentials, and its base URL comes from `VITE_API_URL`.
- Every private route is a child of the `PrivateLayout` route in `app/router.tsx`, which runs `requireAuthLoader`. JavaScript can't read the cookie, so the loader asks the API (`GET /auth/me`) and redirects to `/login?redirect=…` on `401` before the page renders. If the session can't be confirmed at all, it fails closed with a "log in" card. Admin and staff routes add `requireRoleLoader(role)`, which throws `403` to `RouteErrorPage`. Never guard a private page only inside its component.
- On `401 UNAUTHENTICATED`, `apiClient` runs one shared `POST /auth/refresh` and retries once. If the refresh fails it sets the `me` query to `null`, and `PrivateLayout` sends the user to log in. Sign-in success must call `setSignedInUser(user)` (`api/auth.ts`), or the loader still sees the cached `null`. Signing out (log out, delete account, password reset) calls `clearSession()`, which nulls `me` and resets every other query. When that happens on a private page, first `await navigate("/", { replace: true, flushSync: true })`; otherwise the session update renders before the navigation and `PrivateLayout` redirects to login. `flushSync` needs `RouterProvider` from `react-router/dom`.
- Form server errors go through `applyServerErrors(error, setError, formFields)` (`api/apply-server-errors.ts`): each `fields` entry lands on its input, and anything else on `root.server`.
- Prices are integer cents, displayed through `Money`. Times arrive in UTC and display in the browser's timezone.
- Cart and availability queries use `staleTime: 0`, and the catalog uses about 60 seconds. Cart mutations are never optimistic: refetch after success, because only the server decides the resulting state.
- Sorting uses the API's two names in the query and in the page URL too: `sortingParameter` and `sortingValue` (`TSorting<P>` in `api/sorting.ts`; `readSorting`/`writeSorting` in `shared/sorting/`). A sort `Select` has one option per pair, valued with `sortingKey()` (`"price:ASC"`).
- Countdowns use the server's `expiresAt` and `serverNow`, never the browser clock's absolute time.

### TypeScript (fe)

`erasableSyntaxOnly` and `verbatimModuleSyntax` are on, so don't use `enum`, and use `import type` for types.

## Back-end architecture

`be/src/` mirrors `fe/src/`. Under it:

- `worker.js` — the second entry point: no HTTP port, runs the scheduled jobs (`jobs/`) with the `cron` package, and waits for running jobs on SIGTERM
- `jobs/` — one file per job (`{ name, run }`, where `run` calls a module's public function and returns `{ items, details }`), the registry (`index.js`), `runner.js` (a `job_runs` row and a Postgres advisory lock per run), `scheduler.js` and `cli.js` (`npm run job`). Schedules live in `config/cron.js`
- `server.js` — the only file that calls `listen`. Checks the env, connects to Postgres and Redis, starts the email outbox poller, and closes cleanly on SIGTERM
- `app/` — top-level wiring only: `create-app.js` (the middleware order) and `routes.js` (the `/api/v1` route table). `createApp()` never listens, so tests can use Supertest
- `config/` — `env.js` (the only reader of `process.env`), `auth.js` (auth constants, rate limits), `database.js` (Sequelize per `NODE_ENV`, also read by sequelize-cli)
- `modules/<name>/` — one folder per feature, like `fe` pages: `<name>.routes.js` → `<name>.controller.js` → `<name>.service.js`, plus `<name>.validators.js` and others as needed, and an `index.js` that is the module's public API. Current modules: `auth`, `admin-users`, `audit`, `cart` (cart, checkout and `/reservations` routes), `catalog` (public `/products`, cached in Redis through `catalog.public.js`, and staff-only `/staff/products`, ITEMS_DFA, REDIS_DFA), `dashboard` (the EJS staff page at `/staff/dashboard`), `docs`, `email`, `health`, `reservations` (the checkout hold logic, no Express, CART_DFA)
- `middleware/` — cross-cutting Express middleware, one file each (`require-auth`, `require-role`, `validate`, `rate-limit`, `error-handler`, …), like `fe` guards
- `models/` — one file per Sequelize model; `index.js` creates the instance and wires associations
- `shared/` — framework-free helpers, like `fe/src/shared`: `app-error`, `logger` (hides the secrets in `env.js`, Authorization headers, JWTs and URL passwords from every line, so a logged error object can't leak them), `shared/auth/` (password, tokens, cookies, roles), `shared/email/` (domain check), `shared/stock/` (`evaluateLine()`, the one rule for a cart line's state), `shared/redis/` (one fail-fast `ioredis` client per process), `shared/cache/` (cache-aside namespaces with a generation key, REDIS_DFA)
- `be/db/migrations`, `be/db/seeders` — sequelize-cli files, raw SQL in a transaction

Imports run one way: `server` → `app` → `modules`, and `worker` → `jobs` → `modules` → `middleware` → `models` and `shared`. A module imports another module only through its `index.js`, with no cycles. Middleware and models never import a module. Files are kebab-case; module files are prefixed with the module name.

- API docs: every route in a `*.routes.js` file gets an `@openapi` JSDoc block (path, request, every response code), referencing the shared schemas and error responses in `modules/docs/docs.components.js`. Swagger UI is at `http://localhost:8000/api/docs` (`API_DOCS`, off in production by default). After changing a route, run `npm run openapi:export -w be` and commit `be/openapi.json`, which is `fe`'s contract. Try it out for unsafe methods needs `http://localhost:8000` in `CORS_ORIGINS`, because the CSRF origin check applies to it too.
- Handlers are thin: `validate(chains)` puts the validated, sanitized input on `req.valid`, and handlers read that, never `req.body` or `req.query` (Express 5 re-parses `req.query` on every read, so sanitizers can't write to it).
- Throw `AppError` (or a helper from `shared/app-error.js`). Express 5 forwards rejected promises, so no try/catch or async wrapper. Error responses use one shape: `{ "error": { "code", "message", ... } }`, and validation errors add `fields: [{ field, message }]`.
- Every input field, body or query, is built from `middleware/fields.js` (`bodyText`, `bodyEmail`, `bodyPassword`, `queryInt`, …), never from a bare `body()` or `query()`. The builders check the whole value's type first (express-validator otherwise validates array elements one by one, so `?page=1&page=2` would slip through), normalize Unicode, refuse control and invisible characters and `<` `>` in plain text, and limit length. Reject bad input with a message; never strip it silently. Output is still escaped where it's shown.
- Sorting is the same on every list: two query parameters, `sortingParameter` (what to sort by, from that list's allowlist, e.g. `createdAt`, `price`) and `sortingValue` (`ASC` or `DESC`, capitals only), built with `...querySorting(parameters)` from `middleware/fields.js`. The controller fills the list's default for a missing half, and the service maps the name to a column (never SQL from the client) and breaks ties by `id` in the same direction. Never a single `sort=price_asc` value.
- CSRF has three layers, all required: `SameSite=Strict` session cookies (`shared/auth/cookies.js`), `requireJsonBody` (unsafe methods with a body must be `application/json`, else `415`; the one exception is `multipart/form-data` on exactly `POST /api/v1/staff/products`, for picture uploads, ITEMS_DFA), and `requireTrustedOrigin` (`Origin`, or `Referer`, must be in `CORS_ORIGINS`; a cookie-carrying request with neither is refused). Don't add form-encoded endpoints or relax these without updating AUTH_DFA.
- CORS uses an explicit origin allowlist from `CORS_ORIGINS` with `credentials: true`, because the session cookie is sent cross-origin.
- Any time that SQL compares with `now()` must come from the database's clock too (a column default or `now() + interval`), never `new Date()` from Node: the clocks differ by milliseconds or more, and a row stamped by the API can look like the future to Postgres (the `email_outbox.next_attempt_at` bug, COV-4).
- Redis caches public catalog data only (guide 8.2, REDIS_DFA): never stock (`available` is merged in from Postgres on every hit), the cart, checkout, reservations or the staff list. A write that changes what the public list or a product page shows calls `transaction.afterCommit(invalidateCatalog)`. Rate limits stay in memory, because the cache's Redis evicts keys.
- Sequelize uses migrations only, never `sync()`. `pg` returns `bigint` as a string, so serializers convert ids with `Number()`. Anything that locks admin rows and a user row takes the admin lock first (`User.lockActiveAdmins`), so two requests can't deadlock.
- Email: call `enqueueEmail({ to, template, data, userId }, { transaction })` from `modules/email` inside the transaction of the change it reports. Never call a provider directly. `EMAIL_TRANSPORT=log` prints emails, links included, to the API log; `EMAIL_TRANSPORT=mailjet` sends through Mailjet's Send API (`MAIL_DFA.md`) and refuses reserved domains such as the seeds' `@my-store.local` before the request (a transport that reaches real inboxes sets `deliversToInboxes`); SMTP becomes another file in `modules/email/transports/`. Tests always use `log` or Nock (`test/setup.js` overrides the Mailjet settings from `.env`).

## Skills

Project skills are in `.claude/skills/`:

- `form-create-refactor` — use for every form. It defines the file layout, data loading, and server-error handling.
- `vercel-react-best-practices` — written for React and Next.js. This is a Vite single-page app, so skip the `server-` rules and other Next.js-specific advice, and read its SWR guidance as React Query.
