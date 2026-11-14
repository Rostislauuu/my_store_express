# PDP Implementation Strategy: Senior Front-End → Full-Stack

**Scope:** practical PDP items only. Theoretical items are listed in [section 12](#12-parked-for-the-theory-file) and left for a separate file.
**Repo:** monorepo with `fe/` (React) and `be/` (Express). No design mockups exist, so the UI follows the rules in [section 7](#7-front-end).
**Progress:** tracked in [section 13](#13-progress-tracker), which also explains how to compare the repo against this guide.
**Prepared:** 2026-11-09

---

## 1. Verdict

**Yes, the practical cards fit into one project.**

Build **`my_store`**, a React + Express monorepo for a small e-commerce store on PostgreSQL, whose core feature is the Shopping Cart with Stock Awareness card. That card is the only one that defines a real domain, and the other cards need a domain to work on:

| The cart domain needs | Card it satisfies |
|---|---|
| An API with routes, validation and error handling | Setup Express, Express basics |
| Relational data and an atomic stock reservation | PostgreSQL basics, Sequelize ORM |
| Proof that the race condition is handled | Testing basics, Code coverage |
| Expiring abandoned stock holds | Cron Jobs |
| Fast catalog reads | Redis for caching |
| Welcome and "your cart changed" emails | SendGrid integration |
| A reproducible Postgres + Redis + API + client stack | Boot up project in Docker |
| A UI that shows customers every stock and price change | No card: this is the full-stack part of your promotion goal (section 7) |

Using one project also gives better evidence than separate exercises. Each skill is applied under the constraints of the others. For example, the Redis cache has to stay out of the checkout path, and the cron job has to be safe when two workers overlap.

### Three things that do not merge cleanly

| Item | Why | How to handle it |
|---|---|---|
| **Docker card, steps 3–5** | The card asks you to clone and run someone else's project | Do it literally as a 1-hour warm-up in M0, then dockerize `my_store` |
| **Cart PoC** | The card asks for a *small* runnable slice, so the reviewer should not have to read the whole app | Keep it in one isolated module with its own one-command test (section 6) |
| **SendGrid 2FA and domain authentication** | These are account and DNS tasks with no code | Do them in the SendGrid dashboard and keep screenshots as evidence |

### Before you start

- **Redis is tagged Develop, but its text is all questions.** I treated it as both: you build the cache here, and the written answers go in the theory file.
- **All cards are backend, but the project is full-stack.** The React client has no PDP checklist of its own. Its job is to prove the backend's promises reach a real customer, so it stays small and is scoped in section 7.

---

## 2. Card classification

| # | Card | Tag | Treatment | Where |
|---|---|---|---|---|
| 1 | Cron Jobs | Develop | **Mixed:** "be able to" practical, "should know" parked | M7 |
| 2 | SendGrid/Mailjet integration | Develop | **Practical** | M8 |
| n/a | Shopping Cart with Stock Awareness | Develop | **Practical** (core feature) | M4, M5 |
| 5 | Authentication & Authorization | Plan | Theory, parked | Minimal auth only, see below |
| 6 | Database migrations | Plan | Theory, parked | Practised through Sequelize |
| 7 | SQL / SQL queries | Plan | Theory, parked | Practised through PostgreSQL basics |
| 8 | Redis for caching | Develop | **Mixed:** build it here, written answers parked | M6 |
| 9 | PostgreSQL basics | Develop | **Practical** | M1 |
| 10 | Sequelize ORM | Develop | **Practical** | M2, M3, M5 |
| 11 | Code coverage | Test | **Mixed:** "be able to" practical, "should know" parked | M3, M9 |
| 12 | Testing basics | Test | **Practical** | M3 onward |
| 13 | Boot up project in Docker | Develop | **Practical** | M0 |
| 14 | Express.js basics | Develop | **Practical** | M2 |
| 15 | Setup express.js project | Develop | **Practical** | M0, M2 |

**About auth:** carts need an owner and the welcome email needs a registration. Auth is not a PDP deliverable, but the project builds full account security so the 15 theory answers have something concrete to refer to. That means refresh-token sessions, `customer`, `staff` and `admin` roles, change and reset password, email verification and change, and account deletion. Two-factor authentication and social sign-in are out of scope. It's built in two stages so the cart only waits for the first one. The design is in [`AUTH_DFA.md`](AUTH_DFA.md).

---

## 3. Stack decisions

| Area | Choice | Why |
|---|---|---|
| Repo | npm workspaces: `fe` and `be` | Two packages don't justify Turborepo or Nx. One lockfile, one install |
| API language | Plain JavaScript, CommonJS, current Node LTS | Matches the "[JS BE]" cards and avoids extra Sequelize and nyc toolchain friction |
| Framework | Express | Required |
| Database | PostgreSQL | Required |
| ORM | Sequelize v6 + sequelize-cli | Required. Use migrations only, never `sync()` |
| Validation | express-validator | The card asks for a middleware-based library |
| API docs | swagger-jsdoc + swagger-ui-express | Required |
| Uploads / views | multer / EJS | Required. Used for product images and a staff dashboard |
| Scheduler | `cron` package, in a separate `worker` process | API replicas can scale without duplicating jobs |
| Cache | Redis via `ioredis` | Required |
| Email | `@sendgrid/mail`, Nodemailer for SMTP, Mailpit for local | SDK and SMTP are both required. Mailpit avoids spending trial quota |
| Auth | `argon2`, `jsonwebtoken`, `cookie-parser`, `express-rate-limit` | Argon2id hashing, short access JWTs with rotating refresh tokens, rate-limited credential endpoints. Details in `AUTH_DFA.md` |
| Primary keys | `bigint` identity for `users` and, by default, the other domain tables. `uuid` from `gen_random_uuid()` for `sessions`, `audit_events` and `auth_tokens` | Integer keys keep foreign keys and indexes small. Session ids go into tokens and URLs, so they stay unguessable. `pg` returns `bigint` as a string, so serializers convert ids to numbers |
| Tests | Mocha, Chai, Sinon, Supertest, Chai-HTTP, Nock, Faker | Covers every library on the card. You likely know Jest already, so this adds more to learn |
| Coverage | nyc | Named on the card and pairs naturally with Mocha |

**Version trap:** Chai 5+ and Chai-HTTP 5+ are ESM-only, and nyc does not handle native ESM well. With CommonJS, pin `chai@4` and `chai-http@4`.

The table above covers the repo and `be/`. Front-end choices are in section 7.

---

## 4. Architecture

```
                 ┌────────────── docker compose ──────────────┐
 Browser ───────▶│  fe (React build, served by nginx)         │
    │            │                                            │
    └───────────▶│  be (Express)       worker (cron jobs)     │
    REST + CORS  │      │    │             │    │             │
                 │      │    └─ cache ─▶ redis ◀┘             │
 SendGrid ──────▶│      │  webhooks        │                  │
 webhooks        │      ▼                  ▼                  │
                 │  postgres ◀───── source of truth           │
                 │  mailpit (local email inbox)               │
                 └────────────────────────────────────────────┘
```

```
my_store/
├─ package.json            # workspaces: ["fe", "be"], plus scripts that forward to them
├─ package-lock.json       # the only lockfile
├─ docker-compose.yml  .env.example
├─ .docs/                  # this guide, DFA and C4 .puml files (location set by the COAX template)
├─ be/
│  ├─ package.json  Dockerfile  .nycrc.json  .sequelizerc
│  ├─ openapi.json         # exported from Swagger, consumed by fe
│  ├─ db/{migrations,seeders,sql}/
│  ├─ public/  uploads/  views/
│  ├─ src/
│  │  ├─ server.js  worker.js
│  │  ├─ app/              # create-app.js and the /api/v1 route table only (like fe/src/app)
│  │  ├─ config/  middleware/  models/
│  │  ├─ shared/           # framework-free helpers: errors, logger, shared/auth/, shared/email/ (like fe/src/shared)
│  │  ├─ jobs/             # one file per job, plus the runner and locking
│  │  └─ modules/
│  │     ├─ auth/  catalog/  cart/  email/  webhooks/
│  │     └─ reservations/  # the PoC, with no Express dependency
│  └─ test/{unit,integration,race,factories}/
└─ fe/
   ├─ package.json  Dockerfile  nginx.conf  vite.config.ts  components.json
   ├─ e2e/                 # Playwright
   └─ src/
      ├─ app/              # providers, router
      ├─ layouts/          # main-layout, auth-layout, token-result-layout; one folder each
      ├─ api/              # Axios client, API calls, generated schema.d.ts, query keys
      ├─ pages/            # one folder per route: <page>-page.tsx and index.ts only
      ├─ components/ui/    # generated by shadcn, one folder per element
      ├─ components/<page>/  # components of one page, e.g. components/login/login-form/
      ├─ components/       # reusable composed components, one folder each
      └─ shared/           # Money, QueryState, and similar helpers
```

**Backend paths in the rest of this document are relative to `be/`.** Root scripts forward the common commands, so `npm run dev` starts both apps, and `npm test`, `npm run test:race` and `npm run coverage` work from the root.

**Monorepo details that are easy to get wrong**

- Both Dockerfiles need the **repo root as build context**, because the lockfile lives there. Set `context: .` and `dockerfile: be/Dockerfile` in compose, and add a root `.dockerignore`.
- `be` and `fe` share no code. The **OpenAPI file is the contract** between them, so an endpoint change that breaks the client fails `tsc` in `fe`, provided each Axios call uses the generated types.

**Tables:** `users`, `products`, `product_images`, `carts`, `cart_items`, `reservations`, `reservation_items`, `email_outbox`, `email_events`, `job_runs`, plus the auth tables `sessions`, `audit_events` and `auth_tokens` (see `AUTH_DFA.md`).

---

## 5. Cart design decisions

These go into the DFA. They're settled here because they determine the schema.

### Three rules that drive everything

1. **A cart is a wishlist. Only a reservation holds stock.** Adding to a cart touches no stock.
2. **Cart state is derived when it's read, and background jobs never rewrite cart lines.** Availability, price changes and discontinuation are computed by comparing the line to the product. This makes "never silently modifies" true by construction.
3. **Read-time checks are for the customer, and the reservation is the authority.** The cart view can be out of date a millisecond later. Only the atomic update decides who gets the stock.

### Key columns

- `products`: `price_cents`, `status`, `on_hand`, `reserved`, with `CHECK (reserved >= 0 AND reserved <= on_hand)`. Available stock is `on_hand - reserved`. Price, status and stock share a row so one statement can check all three atomically.
- `cart_items`: `quantity`, `last_seen_price_cents`, `UNIQUE (cart_id, product_id)`.
- `reservations`: `status` (`pending`, `confirmed`, `expired`, `released`), `expires_at`, with a partial unique index on `cart_id` where `status = 'pending'`. A double-clicked checkout can't create two holds.
- `reservation_items`: `quantity`, `unit_price_cents`, which is the locked price.

### The five required situations

| # | Situation | Behaviour |
|---|---|---|
| 1 | 3 in cart, 1 left | The line stays at 3 and shows `available: 1`, state `INSUFFICIENT_STOCK`, with actions "reduce to 1" or "remove". `canCheckout` is false until the customer chooses |
| 2 | Two customers, last unit | The row lock orders the two requests. The first gets a reservation. The second gets a `409` in that same checkout response, naming the product, requested and available quantity. If the other customer's hold later expires, the unit becomes available again |
| 3 | $50 → $60 in cart | The customer sees $60 and "price changed from $50". They pay the price on the checkout screen. If it changed after rendering, checkout returns `409 PRICE_CHANGED` and creates no hold. Once a reservation exists, its price is locked |
| 4 | Discontinued, in 8 carts | Soft status change only, never a hard delete. Lines show `DISCONTINUED` and block checkout until removed. A job sends each of the 8 owners one email, and existing holds are honoured. No new reservations are possible |
| 5 | Cart open for 6 weeks | It's still there and holds no stock. On return, everything is recalculated and every change is shown. After 90 days of inactivity a job archives it, with a warning email 7 days earlier, and it stays restorable |

### Reservation logic

Inside one transaction, for each line **sorted by product id** to prevent deadlocks:

```sql
UPDATE products
SET    reserved = reserved + :qty
WHERE  id = :productId
  AND  status = 'active'
  AND  price_cents = :expectedPriceCents
  AND  on_hand - reserved >= :qty
RETURNING id;
```

- If the update returns zero rows, read the current state of all lines, build a specific reason for each blocker, roll back, and return `409`. Checkout is all-or-nothing.
- At `READ COMMITTED`, a concurrent request waits on the row lock and then re-checks the `WHERE` clause against the committed row. That re-check is what stops overselling.
- Confirming payment (mocked) uses `UPDATE reservations SET status = 'confirmed' WHERE id = :id AND status = 'pending' AND expires_at > now()`, so an expired hold can't be paid.
- Hold length defaults to 15 minutes, set by environment variable.

```json
{
  "error": {
    "code": "CHECKOUT_BLOCKED",
    "items": [
      { "productId": 42, "reason": "INSUFFICIENT_STOCK", "requested": 1, "available": 0 }
    ]
  }
}
```

### Review defense

| Objection | Answer |
|---|---|
| **Situation 2:** "Just subtract stock when they add to cart." | Idle carts would lock sellable stock for weeks, and anyone could drain a product by adding it to carts. You'd need expiry on every cart line, so customers would lose items without having committed to anything. It also doesn't remove the race, because the subtract still has to be atomic. The hold belongs at the point of commitment, with a short expiry. |
| **Situation 3:** "Always charge whatever the current price is." | That breaks the stated invariant: if the price changes between rendering and clicking, the customer pays something they never saw. The current price is what the cart *shows*. The compare at reservation is what makes it the price they *pay*. Honouring the price from add-time is wrong the other way, since a 6-week-old cart would buy at a stale price. |
| **Situation 1:** "Let them try and fail at checkout." | The card says the cart must never let them reach checkout with an unfulfillable quantity, and that failure comes at the worst moment. The read-time check costs almost nothing because the cart already loads its products. The checkout check still exists because the two do different jobs: one informs and the other enforces. |

---

## 6. PoC specification

**Location:** `be/src/modules/reservations/`, callable without HTTP or the front end.
**Run:** `docker compose run --rm test npm run test:race`

| Part | Content |
|---|---|
| Data layer | Migrations for the products and reservation tables, with `CHECK` constraints |
| Logic | `reserveCart()`, `confirmReservation()`, `releaseExpired()` |
| Tests | Real PostgreSQL. A mock or SQLite would prove nothing about row locks |

**Required tests**

1. Two customers, one unit, concurrent: exactly one succeeds and the other gets the specific `409` body.
2. After that race: `reserved = 1`, one reservation row, `on_hand` unchanged.
3. 50 customers, 10 units: exactly 10 succeed, and `reserved` never exceeds `on_hand`.
4. Multi-item checkout where one line fails: nothing is held for any line.
5. Two carts locking the same products in opposite orders: no deadlock.
6. Price changed before reserve: `409 PRICE_CHANGED`, no hold.
7. Expired hold can't be confirmed, and its stock returns.
8. Double-clicked checkout: one hold.

**Two details that make the race test valid**

- **Pool size must be at least the concurrency level.** If the Sequelize pool has fewer connections than simultaneous calls, the pool queues them and the test passes without any real concurrency.
- **Include a negative control.** Add a deliberately naive read-then-write version, used only in the test suite, and assert that it *can* oversell. This shows the test detects the bug. Run it in a loop or with an injected delay so the result is reliable.

---

## 7. Front end

The client's purpose is to make the cart's honesty visible. It should be the quickest part of the PDP for you, so keep the effort on correct states and failure handling, not visuals.

### Working without a design

There are no mockups, so these rules stand in for them:

1. **Use shadcn's default theme**, with the neutral base colour. No custom palette, fonts or brand work.
2. **Build screens from shadcn components and Tailwind utilities only.** No hand-written CSS beyond the `src/index.css` that shadcn generates, and leave `components/ui/` as generated unless a component is genuinely missing something.
3. **One layout shell:** header with catalog, cart badge and account links, plus a content column.
4. **Every data view handles loading, empty and error states** through one shared `QueryState` component.
5. **Status is never colour alone.** Each state has text, and all cart wording lives in one file, `cartLineCopy.ts`.
6. **Phone width must work**, using Tailwind's responsive prefixes.

### Stack

| Area | Choice | Why |
|---|---|---|
| Build | Vite, React, TypeScript | Standard, and TypeScript makes the API contract enforceable |
| Routing | React Router | Simple route table, no SSR needed |
| Server state | TanStack Query | The cart's freshness rules below map directly onto its options |
| UI | shadcn/ui, Tailwind CSS v4 (`@tailwindcss/vite`) | Accessible components with sensible defaults, which replaces the missing design |
| Forms | React Hook Form + Yup, through shadcn's `field` components | Server validation errors map onto fields with `setError`. Build forms with the `form-create-refactor` skill |
| Notifications | Sonner, shadcn's toast | Only for success messages and unexpected errors. Cart problems appear on the line itself |
| Image upload | `react-dropzone` styled with Tailwind | shadcn has no dropzone component |
| API client | Axios + `openapi-typescript` | Types generated from `be/openapi.json` and applied to each Axios call, so the Swagger docs have to stay accurate |
| Tests | Vitest, React Testing Library, MSW, Playwright | Component tests for cart states, one real end-to-end race |

**shadcn components to add:** `button`, `card`, `input`, `label`, `field`, `select`, `table`, `badge`, `alert`, `dialog`, `skeleton`, `pagination`, `sonner`, `separator`, `dropdown-menu`.

**Compose these yourself**, since shadcn doesn't ship them: `QuantityStepper` (two `Button`s around an `Input`), `HoldCountdown`, `ImageDropzone`, and `FormInput` (React Hook Form connected to shadcn's `field` and `Input`). Every component lives in its own folder with an `index.ts`.

### Pages

| Route | Access | Purpose | API |
|---|---|---|---|
| `/` | Public | Catalog with filter, sort, pagination, synced to the URL | `GET /products` |
| `/products/:id` | Public | Details, live availability, add to cart | `GET /products/:id`, `GET /products/:id/availability`, `POST /cart/items` |
| `/register`, `/login` | Public | Forms showing server validation errors per field | `/auth/register`, `/auth/login` |
| `/forgot-password`, `/reset-password`, `/verify-email`, `/confirm-email-change` | Public | Links from auth emails | `/auth/password/*`, `/auth/email/*` |
| `/account` | Any signed-in user | Profile, email, password, delete account | `/auth/*` |
| `/admin/users` | Admin | Search users and change roles | `GET /admin/users`, `PATCH /admin/users/:id/role` |
| `/cart` | Customer | Line states, resolve actions, start checkout | `GET /cart`, `PATCH` and `DELETE /cart/items/:id`, `POST /cart/checkout` |
| `/checkout/:reservationId` | Customer | Locked prices, hold countdown, mock payment | `GET /reservations/:id`, `POST /reservations/:id/confirm`, `POST /reservations/:id/release` |
| `/orders/:reservationId` | Customer | Confirmation | `GET /reservations/:id` |
| `/staff/products` | Staff | Edit price and stock, discontinue, upload images | `/products` write endpoints |

The EJS dashboard from the Express card stays separate and is served by `be`. It's for operations data: job runs, cache stats and low stock.

### Cart line states

`GET /cart` returns a `state` for each line, plus `previousPriceCents` when the price has changed since the customer last saw it.

| `state` | Customer sees | Actions | Blocks checkout |
|---|---|---|---|
| `AVAILABLE` | Normal line | Quantity stepper, capped at available stock; remove | No |
| `INSUFFICIENT_STOCK` | "Only 1 left. You have 3 in your cart." | Reduce to 1; remove | Yes |
| `HELD_BY_OTHERS` | "Reserved by another customer. It may come back within 15 minutes." | Remove; refresh | Yes |
| `OUT_OF_STOCK` | "Out of stock." | Remove | Yes |
| `DISCONTINUED` | Greyed line, "No longer sold." | Remove | Yes |
| Any line with `previousPriceCents` | "Price changed from $50.00 to $60.00" | "Got it", which updates `last_seen_price_cents` | No, but it must be on screen before checkout |

The checkout button is disabled while `canCheckout` is false, and the reasons are listed next to it. That is convenience only. Rule 3 in section 5 still applies, and the client must expect the server to refuse.

### Checkout flow

1. Send each line's quantity and the `expectedPriceCents` **that was actually rendered**.
2. On success, go to `/checkout/:reservationId`.
3. On `409 CHECKOUT_BLOCKED` or `PRICE_CHANGED`, stay on the cart, refetch it, and show the reason on each affected line. A generic error toast isn't acceptable here, because the card requires a clear, specific response.
4. Show a countdown calculated from the server's `expiresAt` and `serverNow`, so a wrong browser clock can't mislead the customer.
5. If the hold expires, or confirm fails, say so plainly and return to the cart.
6. Disable the checkout button while the request is in flight. The partial unique index remains the real double-click protection.

### Data freshness

| Data | Setting | Why |
|---|---|---|
| Cart | `staleTime: 0`, refetch on window focus | A customer returning to an old tab must see the current state |
| Availability | `staleTime: 0`, from an uncached endpoint | Matches the M6 rule that stock is never served from Redis |
| Catalog | `staleTime` around 60 seconds | Descriptive data can lag slightly |
| Cart mutations | No optimistic updates; refetch after success | Only the server can decide the resulting state |

Prices are integer cents, formatted in one `Money` component. Times arrive in UTC and display in the browser's timezone.

### Integration details

- **shadcn setup:** run `npx shadcn@latest init` inside `fe/`, not the repo root, and define the `@/*` path alias in both `tsconfig` and `vite.config.ts`. Commit `components.json` and the generated `components/ui/` files, because shadcn copies source code into your repo instead of installing a package. `npx shadcn@latest add` writes flat files, so move each new file into its own folder and delete any flat duplicates it re-creates for dependencies.
- **Session:** the JWT goes in an `httpOnly`, `SameSite=Strict` cookie, not `localStorage`, so injected scripts can't read it. The Axios client sets `withCredentials: true`, and the API's CORS config needs `credentials: true` with an explicit origin.
- **Don't use the Vite proxy.** The front end runs on port 3000 and the API on port 8000, and calling from `localhost:3000` to `localhost:8000` exercises real CORS, which is what the Express card asks you to configure.
- **Helmet blocks cross-origin images by default.** Set a `same-site` Cross-Origin-Resource-Policy on `/uploads`, or product images won't load in `fe`.
- **Export the contract:** `npm run openapi:export -w be` writes `openapi.json` without a running server, and `npm run api:types -w fe` regenerates the types.
- **Day-to-day:** start Postgres and Redis with `docker compose up -d` (by hand), then `npm run dev` runs `be` and `fe` on the host with fast reloads. The compose `be` service is behind the `api` profile, for running the API in a container. The compose `fe` service serves the nginx production build, with `try_files` falling back to `index.html` and the API URL passed as a build argument.

### Front-end testing

Keep this small. The nyc thresholds apply to `be` only, and `fe` has no coverage target.

- **Component tests:** every row of the cart state table, plus `409` handling, using MSW.
- **Playwright, one spec:** two browser contexts, two customers, one last unit. Both click checkout, one lands on the checkout page, and the other sees the specific message on the cart. This is the race test from section 6, seen from the customer's side.

---

## 8. Roadmap

Estimates are my rough guess for focused hours, so adjust them after M1. The total is **about 160 hours**, or roughly 16 weeks at 10 hours a week. `M` milestones are mainly `be`, and `F` milestones are `fe`.

| Milestone | Hours | Build | Done when |
|---|---|---|---|
| **M0** Bootstrap | 10 | Save this guide as `.docs/IMPLEMENTATION_GUIDE.md` in the repo. Docker warm-up with a third-party repo. Monorepo with `fe` and `be` workspaces, Express skeleton, Vite skeleton, Dockerfile, compose with Postgres and Redis | `docker compose up`, `GET /health` responds, and the Vite app displays it (met; the display was removed after F1 wiring, since every page now reaches the API through `/auth/me`) |
| **M1** PostgreSQL by hand | 8 | Create, populate and query tables in `psql`. Run two sessions and watch one `UPDATE` block the other | `db/sql/` scripts committed and the blocking behaviour understood |
| **M2** API + ORM | 24 | Sequelize, migrations, auth, catalog CRUD, filtering, uploads, views, errors, CORS, Swagger | Catalog works through Swagger UI and all Express items are done |
| **F1** Client foundation | 10 | Layout shell, typed client, register and login, catalog, product page | A customer can browse and sign in, through real CORS |
| **M3** Test harness | 12 | Mocha stack, test database, factories, nyc thresholds, retro-fit M2 tests | `npm test` is green and the coverage gate fails when it should |
| **M4** DFA | 10 | Full COAX document (section 9) | Reviewed by a backend colleague before coding M5 |
| **M5** Cart + PoC | 24 | Cart API, reservation module, race tests | All section 6 tests pass repeatedly |
| **F2** Cart + checkout UI | 14 | Cart line states, blockers, `409` handling, hold countdown, mock payment, component tests | Every state in section 7 is reachable from seeded data and tested |
| **M6** Redis | 8 | Cache-aside on the catalog, invalidation, eviction, fallback, stats | Hit rate is visible and the app survives Redis being stopped |
| **M7** Cron | 10 | Worker, four jobs, locking, `job_runs` logging | Overlap and DST tests pass |
| **M8** Email | 12 | All 9 SendGrid steps | Test, welcome and dynamic emails delivered, webhook events stored |
| **F3** Staff UI + end-to-end | 8 | Staff products page with image upload, Playwright race spec, `fe` Docker image | Situations 3 and 4 can be triggered live from the staff page |
| **M9** Hardening | 9 | Close coverage gaps, performance pass, thin CI for both workspaces, review rehearsal | Section 10 demo runs from a clean clone |

**Auth is larger than the hours above assumed.** `AUTH_DFA.md` splits it into stage A (core, inside M2 and F1, roughly +8 hours) and stage B (email flows, inside M8, roughly +8 hours). Adjust after stage A, like the other estimates.

**Why this order**

- PostgreSQL by hand comes before Sequelize so you can read the SQL that the ORM generates.
- Tests start at M3, not the end, so every later feature is written with tests available.
- The DFA comes before the cart code because the card makes it a design exercise, and M1's locking experiment gives you what you need to write it.
- SendGrid is deliberately late because of the trial clock (section 11).
- Each `F` milestone follows the API it consumes, so the client is built against real endpoints and never against mocks of an API that doesn't exist yet.

### Jobs for M7

| Job | Schedule | Purpose |
|---|---|---|
| `release-expired-reservations` | Every minute | Returns stock from expired holds |
| `flush-email-outbox` | Every minute | Sends queued email |
| `notify-discontinued-carts` | Every 15 minutes | Situation 4, one email per owner |
| `cart-retention` | Daily at 03:00, store timezone | Situation 5, warning and archive |

**Overlap protection has two layers.** An in-process flag and a Redis `SET NX PX` lock prevent wasted work. Correctness comes from `FOR UPDATE SKIP LOCKED` in the SQL, because a lock stored in an evicting cache can disappear.

### Rule for M6

Redis caches catalog data only. The cart view and reservation always read PostgreSQL, because a cached stock count can't be allowed to influence who gets the last unit.

---

## 9. DFA outline (COAX template)

| Section | Content for this feature |
|---|---|
| 1. Feature Description | Business reason, goal, risks, including the five situations and the review defenses |
| 2. Non-Functional Requirements | Reliability (no overselling), performance (hot-row contention), security (cart ownership), scalability. State why the rest aren't affected |
| 3. Sequence Diagram | Mermaid: successful reserve, the two-customer race, price-changed checkout, hold expiry |
| 4. Actions | Modules and functions to create in `be`, and components and hooks in `fe`, detailed enough for another developer |
| 5. C4 Diagrams | **Include them.** The template only allows skipping when there's no architectural change, and this is a new system. Context and Container levels, with `fe`, `be`, `worker`, Postgres and Redis as containers, `.puml` in `.docs/` |
| 6. Database Structure | New tables, columns, indexes and constraints. Note that nothing is changed or removed, because the project is new |
| 7. API Documentation | Cart, checkout and confirm endpoints, with every `409` shape |
| 8. Test Coverage Requirements | 100% of new endpoints tested, as the template requires. No baseline exists to protect, so say that nyc thresholds take its place |

Your card asks you to explain any skipped section in the document instead of omitting it.

---

## 10. Requirement traceability

This section defines what is required, and [section 13](#13-progress-tracker) records how far along each item is. "Evidence" is what you show the reviewer. Paths are relative to `be/`, except in the Front end table. Anything described as notes or a screenshot is saved in `.docs/evidence/`, and the README can link to it.

### Setup express.js project

| ID | Requirement | Implementation | Evidence | Stage |
|---|---|---|---|---|
| SET-1 | Create and initialize an app | `app.js` separate from `server.js` | Repo | M0 |
| SET-2 | Install and configure with npm | `package.json` scripts, env config | `npm run dev` | M0 |
| SET-3 | Create and organize routes | One router per module, under `/api/v1` | Route files | M2 |
| SET-4 | Handle request and response objects | Params, query, body, status codes | API tests | M2 |
| SET-5 | Controllers connected to routes | Route → controller → service | Catalog module | M2 |
| SET-6 | Global middlewares | helmet, request logger, request id | `app.js` | M2 |
| SET-7 | JSON parsing and validation basics | `express.json()` with size limit, validators | `400` tests | M2 |
| SET-8 | Run and test locally | `npm run dev`, `npm test` | Demo | M0, M3 |
| SET-9 | Debug routing and middleware issues | `--inspect` debugging, documented 404 and order bugs | Notes in README | M2 |
| SET-10 | Swagger docs | `/api/docs` | Live UI | M2 |

### Express.js basics

| ID | Requirement | Implementation | Evidence | Stage |
|---|---|---|---|---|
| EXP-1 | Custom middlewares | `requireAuth`, `requireRole`, `requestId` | Tests | M2 |
| EXP-2 | Execution order and request flow | Raw-body webhook route before `express.json()` | M8 webhook works | M2, M8 |
| EXP-3 | Validation via middleware | express-validator chains and a shared result handler | `400` tests | M2 |
| EXP-4 | Centralized error handling | Single 4-argument handler, async wrapper | Tests | M2 |
| EXP-5 | Consistent API errors | `AppError` and one JSON shape | Tests | M2 |
| EXP-6 | CORS | `cors` package with an env allowlist | Allowed and blocked origin tests, plus `fe` calling from its own origin | M2, F1 |
| EXP-7 | File upload and processing | multer product images, type and size limits | Upload tests | M2 |
| EXP-8 | Static files | `/static`, `/uploads` | Image URL loads | M2 |
| EXP-9 | Template engine | EJS staff dashboard: stock, job runs, cache stats | Page | M2, M7 |
| EXP-10 | Debug middleware and request issues | Trace logging per middleware, documented cases | Notes in README | M2 |

### PostgreSQL basics

| ID | Requirement | Implementation | Evidence | Stage |
|---|---|---|---|---|
| PG-1 | Create tables and databases | `db/sql/01_schema.sql` in `psql` | Script | M1 |
| PG-2 | Populate and query | `02_seed.sql`, `03_queries.sql` | Script | M1 |
| PG-3 | Joins | Carts with products and users | Script | M1 |
| PG-4 | Foreign keys | Including `RESTRICT` versus `CASCADE` behaviour | Script | M1 |
| PG-5 | Aggregates | Units held per product, revenue, carts per discontinued item | Script | M1 |
| PG-6 | Updates and deletions | Restock and archive, always preceded by a `SELECT` of the same `WHERE` | Script | M1 |
| PG-7 | Transactions | Two-session blocking experiment, rollback demo | Notes feed the DFA | M1 |

### Sequelize ORM

| ID | Requirement | Implementation | Evidence | Stage |
|---|---|---|---|---|
| SEQ-1 | Set up and configure | `src/config`, `.sequelizerc` | Repo | M2 |
| SEQ-2 | Connect to PostgreSQL | Startup `authenticate()`, also used by `/health` | Health check | M2 |
| SEQ-3 | Maintainable model structure | One file per model, central association setup | `src/models/` | M2 |
| SEQ-4 | Models and fields | All section 4 tables | Models | M2 |
| SEQ-5 | CRUD | Catalog service | API tests | M2 |
| SEQ-6 | Filtered, paginated, sorted queries | `GET /products?status=&minPrice=&sort=&page=` | API tests | M2 |
| SEQ-7 | Model relationships | `hasMany`, `belongsTo`, `belongsToMany` | Models | M2 |
| SEQ-8 | Eager loading | Cart → items → product → images | Cart service | M5 |
| SEQ-9 | Avoid N+1 | Write the N+1 version first, then fix it, with a test asserting query count | Test | M5 |
| SEQ-10 | Reusable scopes | `active`, `inStock`, `expiredHolds` | Models | M2, M7 |
| SEQ-11 | Model validation and limits | Validators plus a test showing `bulkCreate` or raw SQL bypasses them, hence `CHECK` | Test | M2, M5 |
| SEQ-12 | Getters, setters, virtuals | Email normalizing setter, `availableQuantity` virtual, price getter | Unit tests | M2 |
| SEQ-13 | Lifecycle hooks | `beforeSave` password hash, user creation enqueues welcome email | Tests | M2, M8 |
| SEQ-14 | Raw SQL when needed | The reservation `UPDATE`, reporting queries | Reservation module | M5 |
| SEQ-15 | sequelize-cli | `db:migrate`, `db:seed:all` scripts | `package.json` | M2 |
| SEQ-16 | Run migrations safely | Transaction-wrapped, tested up and down | CI step | M2, M9 |
| SEQ-17 | Roll back and troubleshoot | Deliberately failing migration, inspect `SequelizeMeta`, write up the recovery | Notes in README | M2 |
| SEQ-18 | Indexes and FKs in migrations | Partial unique index on holds, composite cart line index | Migrations | M2, M5 |
| SEQ-19 | Alter existing tables | Add `status` and backfill, rename a column | Migrations | M2 |
| SEQ-20 | Transactions | Managed transaction in `reserveCart()` | Race tests | M5 |
| SEQ-21 | Env-based connections | `config.js` with dev, test, production | Separate test DB | M2 |
| SEQ-22 | Connection pooling | Tuned pool, with a test showing exhaustion behaviour | Notes, race test | M5 |
| SEQ-23 | Log and inspect SQL | `logging` with `benchmark: true`, env flag | Dev output | M2 |
| SEQ-24 | Debug ORM and performance | `EXPLAIN ANALYZE` a slow query before and after an index | Notes in README | M9 |

### Testing basics

| ID | Requirement | Implementation | Evidence | Stage |
|---|---|---|---|---|
| TEST-1 | Unit testing basics | Pure `evaluateCartLine()` decision table | `test/unit` | M3, M5 |
| TEST-2 | Framework setup | Mocha, Chai, `.mocharc` | `npm test` | M3 |
| TEST-3 | Test cases and assertions | Price, validation, cart state helpers | `test/unit` | M3 |
| TEST-4 | Mocking and stubbing (Sinon) | Stub email transport, fake timers, spies on cache | Tests | M3, M7 |
| TEST-5 | Async testing | Promises, async/await, one callback-style test | Tests | M3 |
| TEST-6 | API testing | Supertest on all endpoints, Chai-HTTP on one for comparison | `test/integration` | M3 |
| TEST-7 | Test DB with Sequelize | `my_store_test`, migrated per run, cleaned per test | Test setup | M3 |
| TEST-8 | Faker | Factories for users, products, carts | `test/factories` | M3 |
| TEST-9 | Nock | Mock SendGrid API success and failure | Email tests | M8 |

### Code coverage

| ID | Requirement | Implementation | Evidence | Stage |
|---|---|---|---|---|
| COV-1 | Generate reports | `npm run coverage` | Report | M3 |
| COV-2 | Configure collection | `.nycrc.json`, `all: true` | Config | M3 |
| COV-3 | Read and analyze | Written notes on the first baseline | Notes | M3 |
| COV-4 | Find weak areas | List uncovered branches, prioritized by risk | Notes | M9 |
| COV-5 | Minimum thresholds | Lines, statements, functions 85, branches 80, with `check-coverage` | Failing gate demo | M3 |
| COV-6 | Exclude files | Migrations, seeders, config, tests | Config | M3 |
| COV-7 | HTML and LCOV | Both reporters, LCOV uploaded in CI | Artifacts | M3, M9 |
| COV-8 | Improve without meaningless tests | Show the negative control: the naive version gets high coverage and still oversells | Race suite | M5, M9 |
| COV-9 | How mocking affects coverage | Same module measured with stubs and with a real DB | Notes | M9 |
| COV-10 | Debug wrong coverage | Reproduce missing files without `all: true`, and child-process gaps | Notes | M9 |

### Redis for caching

| ID | Requirement | Implementation | Evidence | Stage |
|---|---|---|---|---|
| REDIS-1 | Use for caching | Cache-aside on product list and detail | `lib/cache` | M6 |
| REDIS-2 | In-memory operation | Latency comparison, Postgres versus Redis | Numbers | M6 |
| REDIS-3 | Performance gain | Before and after load test (autocannon) | Numbers | M6 |
| REDIS-4 | Eviction | `allkeys-lru`, small `maxmemory`, observe `evicted_keys` | `INFO stats` | M6 |
| REDIS-5 | Hit and miss | Counters on the dashboard | Dashboard | M6 |
| REDIS-6 | Consistency with DB | Invalidate after commit, TTL as backstop, stale-read test | Test | M6 |
| REDIS-7 | Full or out of memory | Fill the cache and confirm the app keeps working | Notes | M6 |
| REDIS-8 | Drawbacks | Redis down falls back to DB (tested), stampede noted | Test | M6 |
| REDIS-9 | Monitoring | `INFO`, hit ratio, memory on the dashboard | Dashboard | M6 |

### Cron Jobs

| ID | Requirement | Implementation | Evidence | Stage |
|---|---|---|---|---|
| CRON-1 | Create and configure | `worker.js`, job registry | Repo | M7 |
| CRON-2 | Recurring tasks with a package | `cron` package, four jobs | Worker logs | M7 |
| CRON-3 | Configure frequency | Expressions in env-overridable config | Config | M7 |
| CRON-4 | Start, stop, test locally | `CRON_ENABLED`, SIGTERM drain, `npm run job -- <name>` | Demo | M7 |
| CRON-5 | Log and debug | `job_runs` table with duration, count, error | Dashboard | M7 |
| CRON-6 | Prevent overlap | Flag, Redis lock, `SKIP LOCKED` | Two-worker test | M7 |
| CRON-7 | Scheduling and timezone issues | `TIMESTAMPTZ`, explicit timezone, DST-day test | Test | M7 |

### SendGrid

| ID | Requirement | Implementation | Evidence | Stage |
|---|---|---|---|---|
| MAIL-1 | Sign up, API key | Mail-send-only key, `.env` only | Screenshot | M8 |
| MAIL-2 | SDK integration | `EmailTransport` interface, SDK implementation | Code | M8 |
| MAIL-3 | Test email to yourself | `npm run email:test` | Received email | M8 |
| MAIL-4 | Transactional welcome template | Sent on registration | Received email | M8 |
| MAIL-5 | SMTP relay | Nodemailer transport, `EMAIL_TRANSPORT=smtp` | Received email | M8 |
| MAIL-6 | Dynamic template with placeholders | `cart-changed` with `{{firstName}}` and `{{#each items}}` | Received email | M8 |
| MAIL-7 | Event webhooks | Signature check, dedupe on `sg_event_id`, tunnel for local | `email_events` rows | M8 |
| MAIL-8 | 2FA on the account | Dashboard | Screenshot | M8 |
| MAIL-9 | Domain authentication | DNS records for your domain | Verified status | M8 |

### Docker

| ID | Requirement | Implementation | Evidence | Stage |
|---|---|---|---|---|
| DOCK-1 | Install | Docker Desktop | `docker version` | M0 |
| DOCK-2 | Hello World | `docker run hello-world` | Output | M0 |
| DOCK-3 | Clone a Docker project | Small public compose project | Notes | M0 |
| DOCK-4 | Run it | `docker compose up` | Notes | M0 |
| DOCK-5 | Access and confirm | Open the service and verify it | Screenshot | M0 |
| DOCK-6 | Apply it to your own project (extra) | Multi-stage Dockerfile, compose with healthchecks and volumes | Clean-clone demo | M0, M9 |

### Shopping Cart

| ID | Requirement | Implementation | Evidence | Stage |
|---|---|---|---|---|
| CART-1 | Add with quantity | `POST /cart/items` | API test | M5 |
| CART-2 | Change quantity or remove | `PATCH` and `DELETE /cart/items/:id` | API test | M5 |
| CART-3 | View with current price and availability | `GET /cart` | API test | M5 |
| CART-4 | Checkout holds stock | `POST /cart/checkout` | Race suite | M5 |
| CART-5 | Never reach checkout unfulfillable | `canCheckout`, atomic reserve | Tests | M5 |
| CART-6 | No double sale of the last unit | Conditional `UPDATE` | Race suite | M5 |
| CART-7 | Seen price is paid price | `expectedPriceCents`, locked line price | Tests | M5 |
| CART-8 | No silent changes | Derived state, rule 2 | Tests | M5 |
| CART-9 | Situations 1–5 | Section 5 table | One test per situation | M5, M7 |
| CART-10 | DFA document | Section 9 | `.docs/` | M4 |
| CART-11 | PoC code | Section 6 | `npm run test:race` | M5 |
| CART-12 | Review defense | Section 5 | Rehearsal | M9 |

### Front end (not a PDP card)

| ID | Requirement | Implementation | Evidence | Stage |
|---|---|---|---|---|
| FE-1 | Monorepo and app scaffold | npm workspaces, Vite app in `fe/`, shadcn and Tailwind initialized | `npm run dev` starts both | M0 |
| FE-2 | Typed API client | Axios calls typed from `be/openapi.json` | `tsc` fails on a contract break | F1 |
| FE-3 | Register, login, session | `httpOnly` cookie, server errors per field | Demo | F1 |
| FE-4 | Catalog | Filter, sort, pagination in the URL | Demo | F1 |
| FE-5 | Product page | Live availability, add to cart | Demo | F1 |
| FE-6 | Cart line states | Section 7 state table | Component tests | F2 |
| FE-7 | Checkout blockers and `409` handling | Reasons shown per line | Component tests | F2 |
| FE-8 | Hold countdown, mock payment, expiry | Server-based countdown | Demo | F2 |
| FE-9 | Staff product management | Price, stock, discontinue, image upload | Demo | F3 |
| FE-10 | Two-customer race in the browser | Playwright with two contexts | E2E spec | F3 |
| FE-11 | Production container | Multi-stage build, nginx with SPA fallback | Compose demo | F3 |

### Final demo, from a clean clone

1. `docker compose up`, then migrate and seed.
2. Open two browser windows as two customers, plus a staff window, and walk through the five situations in the UI.
3. Run the race suite, including the negative control, then the Playwright spec.
4. Show the worker releasing an expired hold in `job_runs`.
5. Show the cache hit rate, then stop Redis and show the API still working.
6. Register a user, show the welcome email, then the webhook event row.
7. Open the coverage report and show the gate failing when a test is removed.

---

## 11. Risks

| Risk | Mitigation |
|---|---|
| **SendGrid has no permanent free plan.** New accounts get a 60-day trial at 100 emails a day, and paid plans start around $20 a month | Build and test against Mailpit first. Create the account only at M8, and finish the 9 steps inside the trial |
| **Domain authentication needs a domain with DNS access** | Sort out a cheap domain or a subdomain you control before M8. Confirm during signup that the trial includes this |
| **Webhooks need a public URL** | Use a tunnel such as cloudflared or ngrok during development || **Scope creep from the size of the project** | Payment stays mocked. No real orders or shipping |
| **The comfortable front-end work crowds out the backend learning** | The client is limited to the section 7 pages. No visual polish, since there's no design to match, and each `F` milestone starts only after its API milestone is done |
| **Race test passes for the wrong reason** | Pool size rule and negative control from section 6 |
| **Staff reduce stock below what's held** | The `CHECK` constraint rejects it. Return a clear `409` stating how many units are held |
| **Real keys committed to the repo** | `.env` in `.gitignore`, only `.env.example` committed. Rotate any key that leaks |
| **The reviewer wants different card boundaries** | Confirm the single-project approach with your PDP mentor before M0 |

---

## 12. Parked for the theory file

- **Cron Jobs:** the four "should know" items
- **Code coverage:** the seven "should know" items
- **Authentication & Authorization:** 15 questions
- **Database migrations:** 12 questions
- **SQL / SQL queries:** 10 questions
- **Redis for caching:** written answers to the 9 questions (the build is covered in section 10)

---

## 13. Progress tracker

This is the single record of what's finished. Section 10 stays the definition of each requirement, and bundled rows from it are split here into numbered parts such as `CART-9.1`.

To compare your work against the guide, ask: **"Run the PDP progress check from section 13."**

### Column meanings

| Column | Values |
|---|---|
| **Status** | `todo`: nothing exists. `partial`: started, or only some of it works. `failing`: built, but its check fails. `done`: the check passes |
| **Type** | `test`: proven by a passing test or command. `code`: confirmed by reading the named code. `manual`: proven by a file in `.docs/evidence/` |
| **Stage** | The milestone by which the row must be finished |

### Conventions that make checks reliable

**Put the requirement ID in the test title.** A check can then find the exact test for a row, and one test can carry several IDs:

```js
it('[CART-11.1] gives the last unit to exactly one of two customers', async () => { /* ... */ });
```

| Suite | Run one requirement |
|---|---|
| Mocha (`be`) | `npm test -w be -- --grep "\[CART-11.1\]"` |
| Vitest (`fe`) | `npm test -w fe -- -t "FE-6.1"` |
| Playwright (`fe`) | `npx playwright test --grep "FE-10"` from `fe/` |

**Name evidence after the requirement:** `.docs/evidence/MAIL-8.png` or `.docs/evidence/SEQ-17.md`. Never include an API key or other secret in a screenshot or note.

### How to run a progress check

Whoever runs the check, person or Claude, follows these steps in order:

1. Start the stack with `docker compose up -d`. If it can't start, report that, and mark `test` rows as **not verified** without changing their status.
2. Run `npm test`, `npm run coverage`, `npm test -w fe`, `npx tsc --noEmit` in `fe/`, and `npx playwright test` in `fe/`.
3. Run `npm run test:race` 10 times. A race test that passes only some of the time counts as `failing`.
4. Update each row by type:

| Type | `done` only if | Otherwise |
|---|---|---|
| `test` | A test tagged with the ID exists and passes, or the row's command succeeds | Tagged test fails: `failing`. Only some parts pass: `partial`. No tagged test: `todo` |
| `code` | The named code exists and does what the row says | Stub or incomplete: `partial`. Missing: `todo` |
| `manual` | The evidence file exists and shows what the row asks for | Never inferred from the code. No file: `todo` |

5. Watch for a false pass: **`--grep` matching zero tests still exits successfully**, so a row with no matching test is `todo`.
6. Any row that was `done` and no longer passes moves to `failing` and is reported as a regression.
7. Update the Status column, add a line to the check log, and report in this order:
   - **Regressions:** rows that were `done` and now fail
   - **Failing:** ID, and the reason
   - **Partial:** ID, and what's missing
   - **Left in the current milestone:** the earliest milestone with open rows, then the IDs
   - **Later milestones:** count of open rows per milestone
   - **Not verified:** anything that couldn't be checked, and why

### Check log

| Date | Commit | Done | Partial | Failing | Todo | Notes |
|---|---|---|---|---|---|---|
| 2026-11-10 | e714ab7 | 2 | 1 | 0 | 151 | M0 code check. No test runner yet, so every `test` row stays `todo`, and no `.docs/evidence/` exists. SET-2 is `partial` because `.env.example` was never committed. Compose stack healthy, `/health` responds, and Vite shows it cross-origin |

### Setup express.js project

| ID | Status | Type | Stage | Verify |
|---|---|---|---|---|
| SET-1 | done | code | M0 | `be/src/app/create-app.js` exports the app, and only `server.js` calls `listen` |
| SET-2 | done | code | M0 | `be/package.json` has dev and start scripts, and `.env.example` exists |
| SET-3 | done | code | M2 | One router per module, mounted under `/api/v1` |
| SET-4 | todo | test | M2 | Tagged tests cover params, query, body and status codes |
| SET-5 | done | code | M2 | Routes call controllers, and controllers call services |
| SET-6 | done | code | M2 | helmet, request logger and request id are registered in `app/create-app.js` |
| SET-7 | todo | test | M2 | Malformed JSON and invalid bodies return `400` |
| SET-8 | todo | test | M3 | `npm test` passes and `npm run dev` serves `/health` |
| SET-9 | todo | manual | M2 | Evidence shows a reproduced routing or middleware bug and its fix |
| SET-10 | todo | test | M2 | `/api/docs` responds and the exported spec lists every route |

### Express.js basics

| ID | Status | Type | Stage | Verify |
|---|---|---|---|---|
| EXP-1 | todo | test | M2 | `requireAuth`, `requireRole` and `requestId` are tested |
| EXP-2 | todo | test | M8 | Webhook signature check passes, which requires the raw body route to precede `express.json()` |
| EXP-3 | todo | test | M2 | Validation chains return `400` with per-field errors |
| EXP-4 | todo | test | M2 | Sync and async route errors reach the single error handler |
| EXP-5 | todo | test | M2 | Every error response uses the shared JSON shape |
| EXP-6 | todo | test | F1 | Allowed origin passes, blocked origin fails, and `fe` works from its own origin |
| EXP-7 | todo | test | M2 | Valid image uploads, and wrong type or oversized file is rejected |
| EXP-8 | todo | test | M2 | An uploaded image is served, with the correct Cross-Origin-Resource-Policy header |
| EXP-9 | todo | test | M7 | The EJS staff dashboard renders for staff and is refused for customers |
| EXP-10 | todo | manual | M2 | Evidence shows a debugged middleware or request issue |

### PostgreSQL basics

| ID | Status | Type | Stage | Verify |
|---|---|---|---|---|
| PG-1 | todo | test | M1 | `db/sql/01_schema.sql` runs cleanly on an empty database |
| PG-2 | todo | test | M1 | `02_seed.sql` and `03_queries.sql` run cleanly after the schema |
| PG-3 | todo | code | M1 | Scripts contain joins across carts, products and users |
| PG-4 | todo | code | M1 | Scripts define foreign keys and exercise `RESTRICT` and `CASCADE` |
| PG-5 | todo | code | M1 | Scripts contain aggregate queries with `GROUP BY` |
| PG-6 | todo | code | M1 | Scripts contain updates and deletions, each preceded by a matching `SELECT` |
| PG-7 | todo | manual | M1 | Evidence records the two-session blocking experiment and a rollback |

### Sequelize ORM

| ID | Status | Type | Stage | Verify |
|---|---|---|---|---|
| SEQ-1 | done | code | M2 | `src/config` and `.sequelizerc` exist and are used |
| SEQ-2 | todo | test | M2 | `/health` reports the database connection |
| SEQ-3 | done | code | M2 | One file per model, with central association setup |
| SEQ-4 | todo | code | M2 | Every table in section 4 that exists by M2 has a model |
| SEQ-5 | todo | test | M2 | Catalog create, read, update and delete are tested |
| SEQ-6 | todo | test | M2 | Filtering, pagination and sorting are tested together |
| SEQ-7 | todo | code | M2 | `hasMany`, `belongsTo` and `belongsToMany` are defined and used |
| SEQ-8 | todo | test | M5 | The cart loads items, products and images with eager loading |
| SEQ-9 | todo | test | M5 | A query-count assertion on the cart view fails if N+1 returns |
| SEQ-10 | todo | test | M7 | `active`, `inStock` and `expiredHolds` scopes return the right rows |
| SEQ-11 | todo | test | M5 | Validators work, and a test shows `bulkCreate` or raw SQL bypassing them while `CHECK` holds |
| SEQ-12 | todo | test | M2 | Email setter, `availableQuantity` virtual and price getter are tested |
| SEQ-13 | todo | test | M8 | Password is hashed on save, and user creation queues a welcome email |
| SEQ-14 | todo | code | M5 | The reservation `UPDATE` uses `sequelize.query` with bound parameters |
| SEQ-15 | todo | test | M2 | `db:migrate` and `db:seed:all` succeed on an empty database |
| SEQ-16 | todo | test | M9 | Migrations run up, fully undo, and run up again |
| SEQ-17 | todo | manual | M2 | Evidence shows a failed migration, `SequelizeMeta` inspected, and recovery |
| SEQ-18 | todo | code | M5 | Migrations create the partial unique index, the composite index and foreign keys |
| SEQ-19 | todo | code | M2 | Migrations add a column with a backfill and rename a column |
| SEQ-20 | todo | test | M5 | A failed line rolls back all lines in `reserveCart()` |
| SEQ-21 | partial | code | M2 | `config/database.js` has dev, test and production, and tests use a separate database |
| SEQ-22 | todo | manual | M5 | Evidence shows pool settings and exhaustion behaviour |
| SEQ-23 | done | code | M2 | SQL logging with `benchmark: true` is switched by an env flag |
| SEQ-24 | todo | manual | M9 | Evidence shows `EXPLAIN ANALYZE` before and after an index |

### Testing basics

| ID | Status | Type | Stage | Verify |
|---|---|---|---|---|
| TEST-1 | todo | test | M5 | The `evaluateCartLine()` decision table passes |
| TEST-2 | todo | test | M3 | `npm test` runs through Mocha with `.mocharc` |
| TEST-3 | todo | test | M3 | Price, validation and cart state helpers have assertions |
| TEST-4 | todo | test | M7 | Sinon stubs, spies and fake timers are each used in a tagged test |
| TEST-5 | todo | test | M3 | Promise, async/await and callback-style tests exist |
| TEST-6 | todo | test | M3 | Supertest covers all endpoints, and Chai-HTTP covers one |
| TEST-7 | todo | test | M3 | Tests run against `my_store_test`, migrated per run and cleaned per test |
| TEST-8 | todo | code | M3 | Factories in `test/factories` use Faker |
| TEST-9 | todo | test | M8 | Nock covers SendGrid success and failure |

### Code coverage

| ID | Status | Type | Stage | Verify |
|---|---|---|---|---|
| COV-1 | todo | test | M3 | `npm run coverage` produces a report |
| COV-2 | todo | code | M3 | `.nycrc.json` exists and sets `all: true` |
| COV-3 | todo | manual | M3 | Evidence contains written analysis of the first baseline |
| COV-4 | todo | manual | M9 | Evidence lists uncovered branches, prioritized by risk |
| COV-5 | todo | test | M3 | Thresholds are set, `check-coverage` is on, and `npm run coverage` exits 0 |
| COV-6 | todo | code | M3 | Migrations, seeders, config and tests are excluded |
| COV-7 | todo | test | M9 | HTML and LCOV reports are generated, and CI uploads LCOV |
| COV-8 | todo | test | M9 | The naive version reaches high coverage while `CART-11.9` shows it overselling |
| COV-9 | todo | manual | M9 | Evidence compares one module measured with stubs and with a real database |
| COV-10 | todo | manual | M9 | Evidence reproduces missing files or child-process gaps, and the fix |

### Redis for caching

| ID | Status | Type | Stage | Verify |
|---|---|---|---|---|
| REDIS-1 | todo | test | M6 | A second catalog read is served from cache |
| REDIS-2 | todo | manual | M6 | Evidence records latency for Postgres versus Redis |
| REDIS-3 | todo | manual | M6 | Evidence records a before and after load test |
| REDIS-4 | todo | manual | M6 | Evidence shows `allkeys-lru`, a small `maxmemory`, and `evicted_keys` rising |
| REDIS-5 | todo | test | M6 | Hit and miss counters increase correctly |
| REDIS-6 | todo | test | M6 | Updating a product invalidates its cache after commit |
| REDIS-7 | todo | manual | M6 | Evidence shows a full cache with the app still working |
| REDIS-8 | todo | test | M6 | With Redis unavailable, catalog reads fall back to Postgres |
| REDIS-9 | todo | manual | M6 | Evidence shows hit ratio and memory on the dashboard |

### Cron Jobs

| ID | Status | Type | Stage | Verify |
|---|---|---|---|---|
| CRON-1 | todo | code | M7 | `worker.js` and the job registry exist, separate from `server.js` startup |
| CRON-2.1 | todo | test | M7 | `release-expired-reservations` returns stock from expired holds |
| CRON-2.2 | todo | test | M7 | `flush-email-outbox` sends queued email once |
| CRON-2.3 | todo | test | M7 | `notify-discontinued-carts` emails each owner once across repeat runs |
| CRON-2.4 | todo | test | M7 | `cart-retention` warns at the right time and then archives |
| CRON-3 | todo | code | M7 | Cron expressions come from env-overridable config |
| CRON-4 | todo | test | M7 | `CRON_ENABLED` is respected, SIGTERM drains, and `npm run job -- <name>` runs one job |
| CRON-5 | todo | test | M7 | `job_runs` records duration and count, and records the error on failure |
| CRON-6 | todo | test | M7 | Two concurrent workers never process the same hold twice |
| CRON-7 | todo | test | M7 | Explicit timezone is used, and a DST-day schedule behaves correctly |

### SendGrid

| ID | Status | Type | Stage | Verify |
|---|---|---|---|---|
| MAIL-1 | todo | manual | M8 | Evidence shows a mail-send-only key, with its value hidden, and no key in git |
| MAIL-2 | partial | test | M8 | The SDK transport implements `EmailTransport`, tested with Nock. The interface, outbox and `log` transport exist (`modules/email/`, AUTH_DFA 4.6) |
| MAIL-3 | todo | manual | M8 | Evidence shows the test email received |
| MAIL-4 | todo | manual | M8 | Evidence shows the welcome template received after registering |
| MAIL-5 | todo | manual | M8 | Evidence shows an email received with `EMAIL_TRANSPORT=smtp` |
| MAIL-6 | todo | manual | M8 | Evidence shows `cart-changed` received with placeholders filled |
| MAIL-7 | todo | test | M8 | Invalid signatures are rejected and duplicate `sg_event_id` values are stored once |
| MAIL-8 | todo | manual | M8 | Evidence shows 2FA enabled |
| MAIL-9 | todo | manual | M8 | Evidence shows the domain verified |

### Docker

| ID | Status | Type | Stage | Verify |
|---|---|---|---|---|
| DOCK-1 | todo | manual | M0 | Evidence shows `docker version` output |
| DOCK-2 | todo | manual | M0 | Evidence shows the "Hello from Docker!" message |
| DOCK-3 | todo | manual | M0 | Evidence names the cloned third-party project |
| DOCK-4 | todo | manual | M0 | Evidence shows its containers running |
| DOCK-5 | todo | manual | M0 | Evidence shows the service open and working |
| DOCK-6 | todo | test | M9 | From a clean clone, `docker compose up` brings every service to healthy |

### Shopping Cart: API and invariants

| ID | Status | Type | Stage | Verify |
|---|---|---|---|---|
| CART-1 | todo | test | M5 | Adding a product with a quantity works, and invalid quantities are rejected |
| CART-2 | todo | test | M5 | Changing quantity and removing a line work, for the owner only |
| CART-3 | todo | test | M5 | `GET /cart` returns current price, availability and line state |
| CART-4 | todo | test | M5 | Checkout creates a reservation that holds stock |
| CART-5 | todo | test | M5 | `canCheckout` is false with any blocker, and the server refuses anyway |
| CART-6 | todo | test | M5 | Proven by `CART-11.1` to `CART-11.3` |
| CART-7 | todo | test | M5 | A reservation stores the price shown, and later price changes don't affect it |
| CART-8 | todo | test | M5 | No job or read changes a cart line's quantity or removes it |

### Shopping Cart: the five situations

| ID | Status | Type | Stage | Verify |
|---|---|---|---|---|
| CART-9.1 | todo | test | M5 | 3 in cart, 1 left: line stays at 3, `INSUFFICIENT_STOCK`, checkout blocked |
| CART-9.2 | todo | test | M5 | Two customers, last unit: one reservation, and a specific `409` for the other |
| CART-9.3 | todo | test | M5 | $50 to $60: customer sees $60 with the old price, and a stale price gets `409 PRICE_CHANGED` |
| CART-9.4 | todo | test | M7 | Discontinued product: lines blocked, existing holds honoured, one email per owner |
| CART-9.5 | todo | test | M7 | 6-week cart intact and recalculated, with warning and archive only after the 90-day limit |

### Shopping Cart: DFA document

| ID | Status | Type | Stage | Verify |
|---|---|---|---|---|
| CART-10.1 | todo | code | M4 | Feature Description covers business reason, goal, risks and the five situations |
| CART-10.2 | todo | code | M4 | Non-Functional Requirements are listed, with omissions explained |
| CART-10.3 | todo | code | M4 | Mermaid diagrams cover reserve, race, price change and expiry |
| CART-10.4 | todo | code | M4 | Actions name the modules and functions for `be` and `fe` |
| CART-10.5 | todo | code | M4 | C4 Context and Container `.puml` files are in `.docs/` |
| CART-10.6 | todo | code | M4 | Database Structure covers tables, columns, indexes and constraints |
| CART-10.7 | todo | code | M4 | API Documentation includes every `409` shape |
| CART-10.8 | todo | code | M4 | Test Coverage Requirements state the 100% endpoint rule and nyc thresholds |
| CART-10.9 | todo | manual | M4 | Evidence shows a backend colleague reviewed the DFA |

### Shopping Cart: proof-of-concept tests

| ID | Status | Type | Stage | Verify |
|---|---|---|---|---|
| CART-11.1 | todo | test | M5 | Concurrent, one unit: exactly one succeeds, with pool size at least the concurrency level |
| CART-11.2 | todo | test | M5 | After the race: `reserved = 1`, one reservation, `on_hand` unchanged |
| CART-11.3 | todo | test | M5 | 50 customers, 10 units: exactly 10 succeed |
| CART-11.4 | todo | test | M5 | One failing line means nothing is held for any line |
| CART-11.5 | todo | test | M5 | Opposite lock orders produce no deadlock |
| CART-11.6 | todo | test | M5 | Price changed before reserve: `409 PRICE_CHANGED`, no hold |
| CART-11.7 | todo | test | M5 | An expired hold can't be confirmed, and its stock returns |
| CART-11.8 | todo | test | M5 | Double-clicked checkout creates one hold |
| CART-11.9 | todo | test | M5 | Negative control: the naive read-then-write version can oversell |

### Shopping Cart: review defense

| ID | Status | Type | Stage | Verify |
|---|---|---|---|---|
| CART-12.1 | todo | manual | M9 | Evidence records a rehearsed answer to "subtract stock on add to cart" |
| CART-12.2 | todo | manual | M9 | Evidence records a rehearsed answer to "always charge the current price" |
| CART-12.3 | todo | manual | M9 | Evidence records a rehearsed answer to "let them fail at checkout" |

### Front end

| ID | Status | Type | Stage | Verify |
|---|---|---|---|---|
| FE-1 | done | code | M0 | Root workspaces include `fe` and `be`, with shadcn and Tailwind initialized in `fe/` |
| FE-2 | todo | test | F1 | `npm run api:types -w fe` produces no diff and `tsc --noEmit` passes |
| FE-3 | todo | manual | F1 | Evidence shows register and login, per-field server errors, and an `httpOnly` cookie |
| FE-4 | todo | manual | F1 | Evidence shows filter, sort and pagination reflected in the URL |
| FE-5 | todo | manual | F1 | Evidence shows live availability and add to cart |
| FE-6.1 | todo | test | F2 | `AVAILABLE` line renders with stepper capped at available stock |
| FE-6.2 | todo | test | F2 | `INSUFFICIENT_STOCK` renders its message, reduce action, and blocks checkout |
| FE-6.3 | todo | test | F2 | `HELD_BY_OTHERS` renders its message and blocks checkout |
| FE-6.4 | todo | test | F2 | `OUT_OF_STOCK` renders its message and blocks checkout |
| FE-6.5 | todo | test | F2 | `DISCONTINUED` renders greyed, offers remove only, and blocks checkout |
| FE-6.6 | todo | test | F2 | A line with `previousPriceCents` shows old and new price, with "Got it" |
| FE-7 | todo | test | F2 | Each `409` keeps the customer on the cart and shows reasons per line |
| FE-8 | todo | manual | F2 | Evidence shows the server-based countdown, mock payment, and expiry return |
| FE-9 | todo | manual | F3 | Evidence shows price, stock, discontinue and image upload working |
| FE-10 | todo | test | F3 | Playwright: two contexts, one reaches checkout and one sees the specific message |
| FE-11 | todo | test | F3 | The compose `fe` service serves the build, and a deep route returns `index.html` |

---

*SendGrid terms: [Twilio SendGrid changelog](https://static1.twilio.com/en-us/changelog/sendgrid-free-plan), [2026 pricing summary](https://automationatlas.io/answers/sendgrid-pricing-explained-2026/). DFA structure: [COAX DFA template](https://coaxsoft.github.io/coax_dfa).*
