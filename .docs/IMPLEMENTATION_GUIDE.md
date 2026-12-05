# PDP Implementation Strategy: Senior Front-End → Full-Stack

**Scope:** practical PDP items only. Theoretical items are listed in [section 12](#12-parked-for-the-theory-file) and left for a separate file.
**Repo:** monorepo with `fe/` (React) and `be/` (Express). No design mockups exist, so the UI follows the rules in [section 7](#7-front-end).
**Progress:** tracked in [section 13](#13-progress-tracker), which also explains how to compare the repo against this guide.
**Prepared:** 2026-11-09. **Last progress check:** 2026-11-30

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
| Welcome and "your cart changed" emails | Sendgrid/Mailjet integration (Mailjet, `MAIL_DFA.md`) |
| A reproducible Postgres + Redis + API + client stack | Boot up project in Docker |
| A UI that shows customers every stock and price change | No card: this is the full-stack part of your promotion goal (section 7) |

Using one project also gives better evidence than separate exercises. Each skill is applied under the constraints of the others. For example, the Redis cache has to stay out of the checkout path, and the cron job has to be safe when two workers overlap.

### 1.1 Three things that do not merge cleanly

| Item | Why | How to handle it |
|---|---|---|
| **Docker card, steps 3–5** | The card asks you to clone and run someone else's project | Steps 4 and 5 are shown on `my_store`'s own compose stack (`DOCK-4.md`, `DOCK-5.md`). Step 3 stays partial until a project is actually cloned with Git: a small third-party one, or `my_store` from GitHub once it's pushed |
| **Cart PoC** | The card asks for a *small* runnable slice, so the reviewer should not have to read the whole app | Keep it in one isolated module with its own one-command test (section 6) |
| **Mailjet 2FA and domain authentication** | These are account and DNS tasks with no code | Do them in the Mailjet dashboard and keep screenshots as evidence. MAIL-8's wording names SendGrid; 2FA on the Mailjet account is the same item (confirm with the mentor) |

### 1.2 Before you start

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
| API language | Plain JavaScript, CommonJS, current Node LTS | Matches the "[JS BE]" cards and avoids extra Sequelize toolchain friction |
| Framework | Express | Required |
| Database | PostgreSQL | Required |
| ORM | Sequelize v6 + sequelize-cli | Required. Use migrations only, never `sync()` |
| Validation | express-validator | The card asks for a middleware-based library |
| API docs | swagger-jsdoc + swagger-ui-express | Required |
| Uploads / views | multer + `sharp` / EJS | Required. multer takes product images in memory, and `sharp` re-encodes them to WebP with metadata dropped (ITEMS_DFA). EJS renders a staff dashboard |
| Scheduler | `cron` package, in a separate `worker` process | API replicas can scale without duplicating jobs |
| Cache | Redis via `ioredis` | Required |
| Email | Mailjet: `node-mailjet` (Send API v3.1), Nodemailer for its SMTP relay, Mailpit for local | SDK and SMTP are both required. Mailjet, not SendGrid, because its free plan is permanent (decided 2026-11-28, `MAIL_DFA.md`). Mailpit avoids spending the daily quota |
| Auth | `argon2`, `jsonwebtoken`, `cookie-parser`, `express-rate-limit` | Argon2id hashing, short access JWTs with rotating refresh tokens, rate-limited credential endpoints. Details in `AUTH_DFA.md` |
| Primary keys | `bigint` identity for `users` and, by default, the other domain tables. `uuid` from `gen_random_uuid()` for `sessions`, `audit_events` and `auth_tokens` | Integer keys keep foreign keys and indexes small. Session ids go into tokens and URLs, so they stay unguessable. `pg` returns `bigint` as a string, so serializers convert ids to numbers |
| Tests | Vitest, Supertest, Faker, Chai-HTTP (one comparison file), Nock (M8) | One runner for `be` and `fe`. Vitest's `expect` takes Chai-style assertions, and `vi` replaces Sinon for spies, stubs and fake timers. Files run one at a time, each in its own process, because they share one test database |
| Coverage | `@vitest/coverage-v8` | Built into Vitest and reads native Node coverage, so CommonJS and ESM both work |

**CommonJS trap:** Vitest can't be `require()`d, so `be` turns on `globals: true` and its test files use `describe`, `it` and `expect` without importing them. `vi.mock` only intercepts `import`, not `require()`, so stub by replacing a property (`vi.spyOn(object, "method")`) instead.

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
 Mailjet ───────▶│      │  webhooks        │                  │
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
│  └─ evidence/            # one file per requirement that needs notes or a screenshot (COV-3.md, MAIL-8.png)
├─ be/
│  ├─ package.json  Dockerfile  vitest.config.mjs  .sequelizerc
│  ├─ openapi.json         # exported from Swagger, consumed by fe
│  ├─ db/{migrations,seeders}/
│  ├─ scripts/             # export-openapi.js
│  ├─ public/  uploads/  views/
│  ├─ src/
│  │  ├─ server.js  worker.js
│  │  ├─ app/              # create-app.js and the /api/v1 route table only (like fe/src/app)
│  │  ├─ config/  middleware/  models/
│  │  ├─ shared/           # framework-free helpers: errors, logger, auth/, email/, redis/, cache/ (like fe/src/shared)
│  │  ├─ jobs/             # one file per job, plus the runner and locking
│  │  └─ modules/
│  │     ├─ auth/  admin-users/  audit/  catalog/  cart/  dashboard/  docs/  email/  health/  webhooks/
│  │     └─ reservations/  # the PoC, with no Express dependency
│  ├─ coverage/            # npm run coverage writes HTML and lcov.info here (gitignored)
│  └─ test/                # global-setup.mjs (creates and migrates my_store_test), setup.js (env per file)
│     ├─ unit/  integration/  race/
│     ├─ factories/        # Faker-backed builders: createUser, createProduct, hold, createAuthToken
│     └─ helpers/          # api (Supertest, cookie sessions), db, email (queued mail, tokens), rate-limits
└─ fe/
   ├─ package.json  Dockerfile  nginx.conf  vite.config.ts  components.json
   ├─ e2e/                 # Playwright
   └─ src/
      ├─ app/              # providers, router
      ├─ layouts/          # main-layout, private-layout, auth-layout, token-result-layout; one folder each
      ├─ api/              # Axios client, API calls, generated schema.d.ts, query keys
      ├─ pages/            # one folder per route: <page>-page.tsx and index.ts only
      ├─ components/ui/    # generated by shadcn, one folder per element
      ├─ components/<page>/  # components of one page, e.g. components/login/login-form/
      ├─ components/guards/  # what the route guards render (access-denied)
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

These go into the DFA, [`CART_DFA.md`](CART_DFA.md), which has the details. They're summarized here because they determine the schema.

### 5.1 Three rules that drive everything

1. **A cart is a wishlist. Only a reservation holds stock.** Adding to a cart touches no stock.
2. **Cart state is derived when it's read, and background jobs never rewrite cart lines.** Availability, price changes and discontinuation are computed by comparing the line to the product. This makes "never silently modifies" true by construction.
3. **Read-time checks are for the customer, and the reservation is the authority.** The cart view can be out of date a millisecond later. Only the atomic update decides who gets the stock.

### 5.2 Key columns

- `products`: `price` (integer cents, like every price column), `status`, `on_hand`, `reserved`, with `CHECK (reserved >= 0 AND reserved <= on_hand)`. Available stock is `on_hand - reserved`. Price, status and stock share a row so one statement can check all three atomically.
- `carts`: one per user, `UNIQUE (user_id)`. The row is what cart writes and checkout lock.
- `cart_items`: `quantity`, `last_seen_price`, primary key `(cart_id, product_id)`.
- `reservations`: `status` (`pending`, `confirmed`, `expired`, `released`), `expires_at`, with a partial unique index on `user_id` where `status = 'pending'`. A double-clicked checkout can't create two holds.
- `reservation_items`: `quantity`, `unit_price`, which is the locked price.

### 5.3 The five required situations

| # | Situation | Behaviour |
|---|---|---|
| 1 | 3 in cart, 1 left | The line stays at 3 and shows `available: 1`, state `INSUFFICIENT_STOCK`, with actions "reduce to 1" or "remove". `canCheckout` is false until the customer chooses |
| 2 | Two customers, last unit | The row lock orders the two requests. The first gets a reservation. The second gets a `409` in that same checkout response, naming the product, requested and available quantity. If the other customer's hold later expires, the unit becomes available again |
| 3 | $50 → $60 in cart | The customer sees $60 and "price changed from $50". They pay the price on the checkout screen. If it changed after rendering, checkout returns `409 CHECKOUT_BLOCKED` with reason `PRICE_CHANGED` and creates no hold. Once a reservation exists, its price is locked |
| 4 | Discontinued, in 8 carts | Soft status change only, never a hard delete. Lines show `DISCONTINUED` and block checkout until removed. The discontinue transaction queues one email to each of the 8 owners, and existing holds are honoured. No new reservations are possible |
| 5 | Cart open for 6 weeks | It's still there and holds no stock. On return, everything is recalculated and every change is shown. It never expires: there's one cart per customer and it holds nothing, so there's nothing to clean up |

### 5.4 Reservation logic

Inside one transaction, after locking the customer's cart row:

```sql
SELECT id, status, price, on_hand, reserved
FROM   products
WHERE  id = ANY(:productIds)
ORDER  BY id   -- one lock order for every transaction, so no deadlocks
FOR    UPDATE;
```

- Every line is checked on the locked rows with the same `evaluateLine()` the cart view uses, plus `price = expectedPriceCents`. If any line is blocked, roll back and return `409` listing every blocked line. Checkout is all-or-nothing.
- Otherwise run `UPDATE products SET reserved = reserved + :qty` per line, and insert the reservation and its items with the locked prices.
- At `READ COMMITTED`, a concurrent checkout waits on the row lock and then reads the committed row. That wait is what stops overselling, and `CHECK (reserved <= on_hand)` backs it up.
- There's no payment step. "Buy" confirms the reservation: it locks it and requires `status = 'pending' AND expires_at > now()`, so an expired hold can't be bought. It compares no prices, because the hold locked them at checkout.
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

### 5.5 Review defense

| Objection | Answer |
|---|---|
| **Situation 2:** "Just subtract stock when they add to cart." | Idle carts would lock sellable stock for weeks, and anyone could drain a product by adding it to carts. You'd need expiry on every cart line, so customers would lose items without having committed to anything. It also doesn't remove the race, because the subtract still has to be atomic. The hold belongs at the point of commitment, with a short expiry. |
| **Situation 3:** "Always charge whatever the current price is." | That breaks the stated invariant: if the price changes between rendering and clicking, the customer pays something they never saw. The current price is what the cart *shows*. The compare at reservation is what makes it the price they *pay*. Honouring the price from add-time is wrong the other way, since a 6-week-old cart would buy at a stale price. |
| **Situation 1:** "Let them try and fail at checkout." | The card says the cart must never let them reach checkout with an unfulfillable quantity, and that failure comes at the worst moment. The read-time check costs almost nothing because the cart already loads its products. The checkout check still exists because the two do different jobs: one informs and the other enforces. |

---

## 6. PoC specification

**Location:** `be/src/modules/reservations/`, callable without HTTP or the front end.
**Run:** `npm run test:race` from the root, with Postgres up (`docker compose up -d`). There's no compose `test` service; add one in M9 if the clean-clone demo needs the suite to run inside Docker.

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
6. Price changed before reserve: `409 CHECKOUT_BLOCKED` with `PRICE_CHANGED`, no hold.
7. Expired hold can't be confirmed, and its stock returns.
8. Double-clicked checkout: one hold.

**Two details that make the race test valid**

- **Pool size must be at least the concurrency level.** If the Sequelize pool has fewer connections than simultaneous calls, the pool queues them and the test passes without any real concurrency.
- **Include a negative control.** Add a deliberately naive read-then-write version (the same code without `FOR UPDATE`), used only in the test suite, and assert that it *can* oversell. This shows the test detects the bug. Run it in a loop or with an injected delay so the result is reliable.

---

## 7. Front end

The client's purpose is to make the cart's honesty visible. It should be the quickest part of the PDP for you, so keep the effort on correct states and failure handling, not visuals.

### 7.1 Working without a design

There are no mockups, so these rules stand in for them:

1. **Use one light palette, set only in the `:root` tokens of `src/index.css`:** pastel lavender `primary` with dark text, mint `secondary`, peach `accent`. No custom fonts or brand work, and new colours stay light. Because `primary` is light, text on white uses `text-primary-foreground`, not `text-primary`. (This replaced the original "shadcn default, neutral base" rule.)
2. **Build screens from shadcn components and Tailwind utilities only.** `src/index.css` is the only CSS file. Beyond the theme tokens it holds just the react-datepicker restyle and one unlayered pointer-cursor rule for clickable elements, so components don't add `cursor-pointer`. Leave `components/ui/` as generated unless a component is genuinely missing something.
3. **One layout shell:** header with catalog, cart badge and account links, plus a content column.
4. **Every data view handles loading, empty and error states** through one shared `QueryState` component.
5. **Status is never colour alone.** Each state has text. Cart line wording lives in one file, `shared/cart/cart-line-copy.ts`, alongside `add-to-cart-copy.ts` and `shared/products/product-copy.ts`.
6. **Phone width must work**, using Tailwind's responsive prefixes.

### 7.2 Stack

| Area | Choice | Why |
|---|---|---|
| Build | Vite, React, TypeScript | Standard, and TypeScript makes the API contract enforceable |
| Routing | React Router | Simple route table, no SSR needed |
| Server state | TanStack Query | The cart's freshness rules below map directly onto its options |
| UI | shadcn/ui, Tailwind CSS v4 (`@tailwindcss/vite`) | Accessible components with sensible defaults, which replaces the missing design |
| Forms | React Hook Form + Yup, through shadcn's `field` components | Server validation errors map onto fields with `setError`. Build forms with the `form-create-refactor` skill |
| Notifications | Sonner, shadcn's toast | Only for success messages and unexpected errors. Cart problems appear on the line itself |
| Image upload | `react-dropzone` styled with Tailwind | shadcn has no dropzone component |
| Dates | `react-datepicker` + `date-fns`, in a shadcn `Popover` | One range field instead of two native date inputs, with quick ranges. Restyled in `index.css` with the theme tokens instead of the library's stylesheet; `date-fns` also reads and writes the URL's `YYYY-MM-DD` days |
| API client | Axios + `openapi-typescript` | Types generated from `be/openapi.json` and applied to each Axios call, so the Swagger docs have to stay accurate |
| Tests | Vitest, React Testing Library, MSW, Playwright | Component tests for cart states, one real end-to-end race |

**shadcn components to add:** `button`, `card`, `input`, `textarea`, `label`, `field`, `select`, `table`, `badge`, `alert`, `alert-dialog`, `dialog`, `skeleton`, `pagination`, `sonner`, `separator`, `dropdown-menu`, `popover`. All are installed.

**Compose these yourself**, since shadcn doesn't ship them: `QuantityStepper` (two `Button`s around an `Input`), `HoldCountdown`, `ImageDropzone`, `DateRangePicker` (react-datepicker in a `Popover`), and `FormInput` (React Hook Form connected to shadcn's `field` and `Input`). Every component lives in its own folder with an `index.ts`.

### 7.3 Pages

| Route | Access | Purpose | API |
|---|---|---|---|
| `/` | Public | "Products": grid filtered by status and created date, with sort and pagination synced to the URL, and add to cart on each card ([`ITEMS_DFA.md`](ITEMS_DFA.md)). The header logo links here | `GET /products`, `POST /cart/items` |
| `/products/:id` | Public | Details, live availability, add to cart | `GET /products/:id`, `GET /products/:id/availability`, `POST /cart/items` |
| `/register`, `/login` | Public | Forms showing server validation errors per field | `/auth/register`, `/auth/login` |
| `/forgot-password`, `/reset-password`, `/verify-email`, `/confirm-email-change` | Public | Links from auth emails | `/auth/password/*`, `/auth/email/*` |
| `/account` | Any signed-in user | Profile, email, password, delete account | `/auth/*` |
| `/admin/users` | Admin | Search users and change roles | `GET /admin/users`, `PATCH /admin/users/:id/role` |
| `/cart` | Customer | Line states, resolve actions, start checkout | `GET /cart`, `PATCH` and `DELETE /cart/items/:productId`, `POST /cart/checkout` |
| `/checkout/:reservationId` | Customer | Locked prices, hold countdown, "Buy" (no payment form) | `GET /reservations/:id`, `POST /reservations/:id/confirm`, `POST /reservations/:id/release` |
| `/orders/:reservationId` | Customer | Confirmation | `GET /reservations/:id` |
| `/staff/products` | Staff | "Items", from the profile dropdown: table with the same filters, and a modal to create an item with pictures ([`ITEMS_DFA.md`](ITEMS_DFA.md)). Editing price and stock, discontinuing and managing pictures come in the next DFA | `GET` and `POST /staff/products` |

The EJS dashboard from the Express card stays separate and is served by `be` at `/staff/dashboard` (built 2026-11-28, REDIS_DFA). It's for operations data: cache and Redis stats, job runs, low stock, units held, sales, and discontinued items still in carts.

### 7.4 Cart line states

`GET /cart` returns a `state` for each line, plus `previousPriceCents` when the price has changed since the customer last saw it.

| `state` | Customer sees | Actions | Blocks checkout |
|---|---|---|---|
| `AVAILABLE` | Normal line | Quantity stepper, capped at available stock; remove | No |
| `INSUFFICIENT_STOCK` | "Only 1 left. You have 3 in your cart." | Reduce to 1; remove | Yes |
| `HELD_BY_OTHERS` | "Reserved by another customer. It may come back within 15 minutes." | Remove; refresh | Yes |
| `OUT_OF_STOCK` | "Out of stock." | Remove | Yes |
| `DISCONTINUED` | Greyed line, "No longer sold." | Remove | Yes |
| Any line with `previousPriceCents` | "Price changed from $50.00 to $60.00" | "Got it", which updates `last_seen_price` | No, but it must be on screen before checkout |

The checkout button is disabled while `canCheckout` is false, and the reasons are listed next to it. That is convenience only. Rule 3 in section 5 still applies, and the client must expect the server to refuse.

### 7.5 Checkout flow

1. Send each line's quantity and the `expectedPriceCents` **that was actually rendered**.
2. On success, go to `/checkout/:reservationId`.
3. On `409 CHECKOUT_BLOCKED` (its reasons include `PRICE_CHANGED`, even for a price saved a second before the click) or `CART_CHANGED`, stay on the cart, refetch it, and show the reason on each affected line. For price changes, also say which prices changed and ask the customer to check them and click Checkout again. A generic error toast isn't acceptable here, because the card requires a clear, specific response.
4. Show a countdown calculated from the server's `expiresAt` and `serverNow`, so a wrong browser clock can't mislead the customer.
5. If the hold expires, or confirm fails, say so plainly and return to the cart.
6. Disable the checkout button while the request is in flight. The partial unique index remains the real double-click protection.

### 7.6 Data freshness

| Data | Setting | Why |
|---|---|---|
| Cart | `staleTime: 0`, refetch on window focus | A customer returning to an old tab must see the current state |
| Availability | `staleTime: 0`, from an uncached endpoint | Matches the M6 rule that stock is never served from Redis |
| Catalog | `staleTime` around 60 seconds | Descriptive data can lag slightly |
| Cart mutations | No optimistic updates; refetch after success | Only the server can decide the resulting state |

Prices are integer cents, formatted in one `Money` component. Times arrive in UTC and display in the browser's timezone.

### 7.7 Integration details

- **shadcn setup:** run `npx shadcn@latest init` inside `fe/`, not the repo root, and define the `@/*` path alias in both `tsconfig` and `vite.config.ts`. Commit `components.json` and the generated `components/ui/` files, because shadcn copies source code into your repo instead of installing a package. `npx shadcn@latest add` writes flat files, so move each new file into its own folder and delete any flat duplicates it re-creates for dependencies.
- **Session:** the JWT goes in an `httpOnly`, `SameSite=Strict` cookie, not `localStorage`, so injected scripts can't read it. The Axios client sets `withCredentials: true`, and the API's CORS config needs `credentials: true` with an explicit origin.
- **Don't use the Vite proxy.** The front end runs on port 3000 and the API on port 8000, and calling from `localhost:3000` to `localhost:8000` exercises real CORS, which is what the Express card asks you to configure.
- **Helmet blocks cross-origin images by default.** Set a `same-site` Cross-Origin-Resource-Policy on `/uploads`, or product images won't load in `fe`.
- **Export the contract:** `npm run openapi:export -w be` writes `openapi.json` without a running server, and `npm run api:types -w fe` regenerates the types.
- **Day-to-day:** start Postgres and Redis with `docker compose up -d` (by hand), then `npm run dev` runs `be` and `fe` on the host with fast reloads. The compose `be` service is behind the `api` profile, for running the API in a container. The compose `fe` service serves the nginx production build, with `try_files` falling back to `index.html` and the API URL passed as a build argument.

### 7.8 Front-end testing

Keep this small. The coverage thresholds apply to `be` only, and `fe` has no coverage target.

- **Component tests:** every row of the cart state table, plus `409` handling, using MSW.
- **Playwright, one spec:** two browser contexts, two customers, one last unit. Both click checkout, one lands on the checkout page, and the other sees the specific message on the cart. This is the race test from section 6, seen from the customer's side.

---

## 8. Roadmap

Estimates are my rough guess for focused hours, so adjust them after M1. The total is **about 160 hours**, or roughly 16 weeks at 10 hours a week. `M` milestones are mainly `be`, and `F` milestones are `fe`.

| Milestone | Hours | Build | Done when |
|---|---|---|---|
| **M0** Bootstrap | 10 | Save this guide as `.docs/IMPLEMENTATION_GUIDE.md` in the repo. Docker warm-up with a third-party repo. Monorepo with `fe` and `be` workspaces, Express skeleton, Vite skeleton, Dockerfile, compose with Postgres and Redis | `docker compose up`, `GET /health` responds, and the Vite app displays it (met; the display was removed after F1 wiring, since every page now reaches the API through `/auth/me`) |
| **M1** PostgreSQL in the app | 8 | Raw SQL migrations (tables, keys, `CHECK`s, indexes), hand-written locking queries, transactions with row locks | The card's items are shown by the app's own SQL, with no separate scripts |
| **M2** API + ORM | 24 | Sequelize, migrations, auth, catalog CRUD, filtering, uploads, views, errors, CORS, Swagger | Catalog works through Swagger UI and all Express items are done |
| **F1** Client foundation | 10 | Layout shell, typed client, register and login, catalog, product page | A customer can browse and sign in, through real CORS |
| **M3** Test harness | 12 | Vitest, test database, factories, coverage thresholds, retro-fit M2 tests | `npm test` is green and the coverage gate fails when it should |
| **M4** DFA | 10 | Full COAX document (section 9) | Reviewed by a backend colleague before coding M5 |
| **M5** Cart + PoC | 24 | Cart API, reservation module, race tests | All section 6 tests pass repeatedly |
| **F2** Cart + checkout UI | 14 | Cart line states, blockers, `409` handling, hold countdown, "Buy", component tests | Every state in section 7 is reachable from seeded data and tested |
| **M6** Redis | 8 | Cache-aside on the catalog, invalidation, eviction, fallback, stats | Hit rate is visible and the app survives Redis being stopped |
| **M7** Cron | 10 | Worker, three jobs, locking, `job_runs` logging | Overlap and DST tests pass |
| **M8** Email | 12 | All 9 Mailjet steps (`MAIL_DFA.md`) | Test, welcome and dynamic emails delivered, webhook events stored |
| **F3** Staff UI + end-to-end | 8 | Staff products page with image upload, Playwright race spec, `fe` Docker image | Situations 3 and 4 can be triggered live from the staff page |
| **M9** Hardening | 9 | Close coverage gaps, performance pass, thin CI for both workspaces, review rehearsal | Section 10 demo runs from a clean clone |

**Where it stands (2026-11-28).** The work ran out of the order below: the cart (M5, F2) and the catalog (ITEMS_DFA) were built before M1 and before M4's review. M3 caught up afterwards: on 2026-11-20 the suite moved to Vitest and grew to cover every endpoint, with the coverage gate on. On 2026-11-22 PostgreSQL basics was checked against the app's own code, and the Docker card's run-and-access steps were shown on `my_store`. On 2026-11-24 the Cron Jobs card was built around one job, `pick-top-item` (`CRON_DFA.md`). On 2026-11-28 M6 was built: the Redis catalog cache, measured before and after, and the EJS staff dashboard (`REDIS_DFA.md`), which also closed EXP-9 and PG-5. Later on 2026-11-28 M8 started with Mailjet instead of SendGrid (`MAIL_DFA.md`): the Mailjet API transport and Nock tests. The first real email went out the same day (MAIL-3), and on 2026-11-30 both Mailjet templates were created and received (MAIL-4, MAIL-6). MAIL-3 and MAIL-8 were marked done on 2026-11-30, their screenshots still to be saved. The PDP cards stand at 81% done (103 of 127, section 13.1). The table still sets which milestone each row belongs to, but what's left now is:

| Milestone | State | Open |
|---|---|---|
| M0 | Code done | DOCK-2 (`docker run hello-world`) and the Git clone in DOCK-3. DOCK-4 and DOCK-5 are shown on `my_store` |
| M1 | Done | Every item is judged by what the app itself uses. PG-5 closed by the staff dashboard's reports (`SUM`, `GROUP BY`, `HAVING`) |
| M2 | Mostly done | Debugging notes (SET-9, EXP-10, SEQ-17), a stored-column getter (SEQ-12), a backfill and a column rename (SEQ-19). Catalog *editing* (price, stock, discontinue, pictures) moved to the next items DFA |
| F1 | Done except the typed client | FE-2: `openapi-typescript` and the generated types on each call |
| M3 | Done except reading | Vitest, Supertest, Faker factories, the test database, coverage with its gate, and tests for every endpoint. Left: the reading items TEST-1, TEST-4.1 and TEST-7.1 (theory file). The coverage card's M9 rows (COV-4, 8, 9, 10) were done early, in the same pass. CI uploading LCOV is still M9 |
| M4 | Drafted | Rendered C4 images and a backend colleague's review. M5 code exists already, so the review now checks the design against the built code |
| M5 | Done except one call site | CART-9.4 needs the staff discontinue action, which belongs to the next items DFA. SEQ-9 needs the "before" N+1 version, SEQ-22 the pool exhaustion notes |
| F2 | Built, untested | Component tests for FE-6 and FE-7, which need Vitest, React Testing Library and MSW in `fe` |
| M7 | Started | Built: the worker, `job_runs`, overlap protection, DST tests, `pick-top-item` (`CRON_DFA.md`), its cache invalidation and the dashboard's job tables (`REDIS_DFA.md`). Left: moving the sweep and the outbox poll from the API into jobs, and `auth-cleanup` |
| M6 | Done except a screenshot | Built and measured (`REDIS_DFA.md`, `REDIS-2/3/4/7.md`). Left: `REDIS-9.png`, the dashboard under load. Rate limits stay in memory (REDIS_DFA question 1). Optional, not on the card: shave a hit (product-page reads in parallel, about 1 ms; raw SQL for stock, about 0.2 ms; `REDIS-3.md`) |
| M8 | Started | Mailjet chosen (`MAIL_DFA.md`). Built: the Mailjet API transport, `npm run email:test`, Nock tests (MAIL-2, TEST-9); the first real email sent (MAIL-3); the welcome and cart-changed Mailjet templates, created in Mailjet and received (MAIL-4, MAIL-6). 2FA on the Mailjet account (MAIL-8). Next: SMTP, the webhook, the domain, and saving `MAIL-3.png` and `MAIL-8.png` |
| F3 | Started | Items page with create and upload exists. Missing: editing (FE-9), Playwright (FE-10), the `fe` image (FE-11) |

**Suggested next order:** finish M8 by `MAIL_DFA.md`'s steps (SMTP and Mailpit next), then the next items DFA (editing and discontinue), because it closes CART-9.4, FE-9 and F3's live demo of situations 3 and 4. Then the M4 review, the rest of M7 (the sweep and outbox jobs, `auth-cleanup`), and M8. The edit DFA's writes must call `transaction.afterCommit(invalidateCatalog)`, like `createProduct` (REDIS_DFA).

**Auth is larger than the hours above assumed.** `AUTH_DFA.md` splits it into stage A (core, inside M2 and F1, roughly +8 hours) and stage B (email flows, inside M8, roughly +8 hours). Adjust after stage A, like the other estimates.

**Why this order**

- The migrations and the locking queries are raw SQL, so the SQL the ORM generates can be read next to SQL written by hand.
- Tests start at M3, not the end, so every later feature is written with tests available.
- The DFA comes before the cart code because the card makes it a design exercise, and M1's locking experiment gives you what you need to write it.
- Email was planned late because of SendGrid's trial clock. With Mailjet (permanent free plan) the timing no longer matters.
- Each `F` milestone follows the API it consumes, so the client is built against real endpoints and never against mocks of an API that doesn't exist yet.

### 8.1 Jobs for M7

| Job | Schedule | Purpose |
|---|---|---|
| `pick-top-item` (built) | Daily at 00:00, Kyiv time | Makes a random active, in-stock product the one top item (`CRON_DFA.md` 1.4) |
| `release-expired-reservations` | Every minute | Returns stock from expired holds. Until it's built the API runs the same function on an interval |
| `flush-email-outbox` | Every minute | The backstop for queued email; the API still flushes right after each commit |
| `auth-cleanup` | Daily at 05:30, Kyiv time | Deletes ended sessions, used tokens, old audit events (`AUTH_DFA.md` 4.6) and old `job_runs`. Not 03:00 or 04:30: on Kyiv's DST days the `cron` package moves 03:00 to 04:00 and runs 04:xx twice (`CRON_DFA.md` 1.6) |

The cart needs no other job: situation 4's emails are queued by the discontinue transaction, and carts never expire (`CART_DFA.md`).

**Overlap protection has two layers.** `waitForCompletion` (in one process) and a Postgres advisory lock per job (across processes) prevent wasted work; a second run is recorded as `skipped`. Correctness comes from the SQL: `FOR UPDATE SKIP LOCKED`, and for the top item a partial unique index. The planned Redis lock was dropped (`CRON_DFA.md`): an advisory lock needs no extra service and is released when a crashed worker's session ends.

### 8.2 Rule for M6

Built 2026-11-28 (`REDIS_DFA.md`). Redis caches catalog data only. The cart view and reservation always read PostgreSQL, because a cached stock count can't be allowed to influence who gets the last unit.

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
| 8. Test Coverage Requirements | 100% of new endpoints tested, as the template requires. The cart DFA was written before any baseline existed, so it named the thresholds instead. DFAs written from now on name the baseline (`.docs/evidence/COV-3.md`: 98 / 91 / 99 / 99 on 2026-11-20) and require the totals to stay above the gate (85 / 80) |

Your card asks you to explain any skipped section in the document instead of omitting it.

---

## 10. Requirement traceability

This section defines what is required, and [section 13](#13-progress-tracker) records how far along each item is. "Evidence" is what you show the reviewer. Paths are relative to `be/`, except in the Front end table. Anything described as notes or a screenshot is saved in `.docs/evidence/`, and the README can link to it.

### 10.1 Setup express.js project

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

### 10.2 Express.js basics

| ID | Requirement | Implementation | Evidence | Stage |
|---|---|---|---|---|
| EXP-1 | Custom middlewares | `requireAuth`, `requireRole`, `requestId` | Tests | M2 |
| EXP-2 | Execution order and request flow | Raw-body webhook route before `express.json()` | M8 webhook works | M2, M8 |
| EXP-3 | Validation via middleware | express-validator chains and a shared result handler | `400` tests | M2 |
| EXP-4 | Centralized error handling | Single 4-argument handler. No async wrapper: Express 5 forwards rejected promises | Tests | M2 |
| EXP-5 | Consistent API errors | `AppError` and one JSON shape | Tests | M2 |
| EXP-6 | CORS | `cors` package with an env allowlist | Allowed and blocked origin tests, plus `fe` calling from its own origin | M2, F1 |
| EXP-7 | File upload and processing | multer product images, type and size limits | Upload tests | M2 |
| EXP-8 | Static files | `/static`, `/uploads` | Image URL loads | M2 |
| EXP-9 | Template engine | EJS staff dashboard: stock, job runs, cache stats | Page | M2, M7 |
| EXP-10 | Debug middleware and request issues | Trace logging per middleware, documented cases | Notes in README | M2 |

### 10.3 PostgreSQL basics

| ID | Requirement | Implementation | Evidence | Stage |
|---|---|---|---|---|
| PG-1 | Create tables and databases | The raw SQL migrations; `CREATE DATABASE` for the test database | Migrations | M1 |
| PG-2 | Populate and query | Seeders, checkout's `INSERT … RETURNING`, the products and admin user lists | Code | M1 |
| PG-3 | Joins | Carts with products and users (`notifyDiscontinued`), the cart view, the cover join | Code, query-count tests | M1 |
| PG-4 | Foreign keys | `RESTRICT`, `CASCADE` and `SET NULL` in the migrations; account deletion anonymizes because of `RESTRICT` | Migrations, tests | M1 |
| PG-5 | Aggregates | Units held per product, revenue, carts per discontinued item, on the staff dashboard (EXP-9) | Dashboard | M1, M7 |
| PG-6 | Updates and deletions | Relative stock updates, the outbox claim, cart and session deletes | Code | M1 |
| PG-7 | Transactions | Checkout and every multi-step write; `FOR UPDATE` in id order, `SKIP LOCKED` | Race suite | M1 |

### 10.4 Sequelize ORM

| ID | Requirement | Implementation | Evidence | Stage |
|---|---|---|---|---|
| SEQ-1 | Set up and configure | `src/config`, `.sequelizerc` | Repo | M2 |
| SEQ-2 | Connect to PostgreSQL | Startup `authenticate()`, also used by `/health` | Health check | M2 |
| SEQ-3 | Maintainable model structure | One file per model, central association setup | `src/models/` | M2 |
| SEQ-4 | Models and fields | All section 4 tables | Models | M2 |
| SEQ-5 | CRUD | Catalog service | API tests | M2 |
| SEQ-6 | Filtered, paginated, sorted queries | `GET /products?status=&createdFrom=&createdTo=&sortingParameter=&sortingValue=&page=` (`ITEMS_DFA.md`) | API tests | M2 |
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

### 10.5 Testing basics

| ID | Requirement | Implementation | Evidence | Stage |
|---|---|---|---|---|
| TEST-1 | Unit testing basics | Pure `evaluateLine()` decision table | `test/unit` | M3, M5 |
| TEST-2 | Framework setup | Vitest, `vitest.config.mjs` | `npm test` | M3 |
| TEST-3 | Test cases and assertions | Price, validation, cart state helpers | `test/unit` | M3 |
| TEST-4 | Mocking and stubbing (`vi`) | Stub email transport and DNS, simulated Postgres outages, fake `Date` and `setInterval`, spies on the cache (M7) | `test/unit/email-domain.test.js`, `test/integration/background-jobs.test.js` | M3, M7 |
| TEST-5 | Async testing | Promises, async/await, callback-style tests wrapped in a Promise (Vitest has no `done`) | `test/integration/callback-style.test.js` | M3 |
| TEST-6 | API testing | Supertest on all endpoints, Chai-HTTP on two for comparison | `test/integration`, `chai-http.test.js` | M3 |
| TEST-7 | Test DB with Sequelize | `my_store_test`, migrated per run, cleaned per test | Test setup | M3 |
| TEST-8 | Faker | Seeded factories for users, products, carts, holds and email tokens | `test/factories` | M3 |
| TEST-9 | Nock | Mock the Mailjet Send API: success, permanent and retried failures | `mailjet.test.js` | M8 |

### 10.6 Code coverage

| ID | Requirement | Implementation | Evidence | Stage |
|---|---|---|---|---|
| COV-1 | Generate reports | `npm run coverage` | Report | M3 |
| COV-2 | Configure collection | `coverage` in `vitest.config.mjs`, `include: ["src/**/*.js"]` | Config | M3 |
| COV-3 | Read and analyze | Written notes on the first baseline | `COV-3.md` | M3 |
| COV-4 | Find weak areas | List uncovered branches, prioritized by risk | `COV-4.md` | M9 |
| COV-5 | Minimum thresholds | Lines, statements, functions 85, branches 80, in `coverage.thresholds` | Failing gate demo, `COV-5.md` | M3 |
| COV-6 | Exclude files | Only `src` is included, so migrations, seeders and tests fall outside; `server.js`, `config/**` and `modules/docs/**` are excluded | Config | M3 |
| COV-7 | HTML and LCOV | Both reporters, LCOV uploaded in CI | Artifacts | M3, M9 |
| COV-8 | Improve without meaningless tests | Show the negative control: the naive version gets high coverage and still oversells | Race suite, `COV-8.md` | M5, M9 |
| COV-9 | How mocking affects coverage | Same module measured with stubs and with a real DB | `COV-9.md` | M9 |
| COV-10 | Debug wrong coverage | Reproduce untested files missing without `coverage.include`, and child-process gaps | `COV-10.md` | M9 |

### 10.7 Redis for caching

| ID | Requirement | Implementation | Evidence | Stage |
|---|---|---|---|---|
| REDIS-1 | Use for caching | Cache-aside on product list and detail, stock merged in from Postgres | `shared/cache`, `catalog.public.js` | M6 |
| REDIS-2 | In-memory operation | Latency comparison, Postgres versus Redis | Numbers | M6 |
| REDIS-3 | Performance gain | Before and after load test (autocannon) | Numbers | M6 |
| REDIS-4 | Eviction | `allkeys-lru` at 64 MB; the demo shrinks `maxmemory` for a minute and observes `evicted_keys` | `REDIS-4.md` | M6 |
| REDIS-5 | Hit and miss | Counters on the dashboard | Dashboard | M6 |
| REDIS-6 | Consistency with DB | Invalidate after commit, TTL as backstop, stale-read test | Test | M6 |
| REDIS-7 | Full or out of memory | Fill the cache and confirm the app keeps working | Notes | M6 |
| REDIS-8 | Drawbacks | Redis down falls back to DB (tested), stampede noted | Test | M6 |
| REDIS-9 | Monitoring | `INFO`, hit ratio, memory on the dashboard | Dashboard | M6 |

### 10.8 Cron Jobs

| ID | Requirement | Implementation | Evidence | Stage |
|---|---|---|---|---|
| CRON-1 | Create and configure | `worker.js`, job registry | Repo | M7 |
| CRON-2 | Recurring tasks with a package | `cron` package, three jobs | Worker logs | M7 |
| CRON-3 | Configure frequency | Expressions in env-overridable config | Config | M7 |
| CRON-4 | Start, stop, test locally | `CRON_ENABLED`, SIGTERM drain, `npm run job -- <name>` | Demo | M7 |
| CRON-5 | Log and debug | `job_runs` table with duration, count, error | Dashboard | M7 |
| CRON-6 | Prevent overlap | `waitForCompletion`, Postgres advisory lock, `SKIP LOCKED` and a unique index | Two-runs-at-once test | M7 |
| CRON-7 | Scheduling and timezone issues | `TIMESTAMPTZ`, explicit timezone, DST-day test | Test | M7 |

### 10.9 Sendgrid/Mailjet (Mailjet chosen, `MAIL_DFA.md`)

| ID | Requirement | Implementation | Evidence | Stage |
|---|---|---|---|---|
| MAIL-1 | Sign up, API key | Key and secret in `.env` only (Mailjet keys have no scopes) | The emails it sent (`MAIL-2.png`, `MAIL-4.png`, `MAIL-6.png`) | M8 |
| MAIL-2 | SDK integration | `EmailTransport` interface, `node-mailjet` transport | Code, Nock tests, `MAIL-2.png` | M8 |
| MAIL-3 | Test email to yourself | `npm run email:test` | Received email | M8 |
| MAIL-4 | Transactional welcome template | Sent on registration | Received email | M8 |
| MAIL-5 | SMTP relay | Nodemailer transport, `EMAIL_TRANSPORT=smtp` | Received email | M8 |
| MAIL-6 | Dynamic template with placeholders | Mailjet template for `cart-changed` with `{{var:name}}` and a `{% for %}` loop | Received email | M8 |
| MAIL-7 | Event webhooks | Basic auth (Mailjet doesn't sign events), dedupe on message id, event and time, tunnel for local | `email_events` rows | M8 |
| MAIL-8 | 2FA on the account | Dashboard | Screenshot | M8 |
| MAIL-9 | Domain authentication | DNS records for your domain | Verified status | M8 |

### 10.10 Docker

| ID | Requirement | Implementation | Evidence | Stage |
|---|---|---|---|---|
| DOCK-1 | Install | Docker Desktop | `docker version` | M0 |
| DOCK-2 | Hello World | `docker run hello-world` | Output | M0 |
| DOCK-3 | Clone a Docker project | A small public compose project, or `my_store` cloned fresh from GitHub | Notes | M0 |
| DOCK-4 | Run it | `docker compose --profile api up -d` on `my_store` | `DOCK-4.md` | M0 |
| DOCK-5 | Access and confirm | `/health`, `/api/docs`, a products request, `psql` and `redis-cli` inside their containers | `DOCK-5.md` | M0 |
| DOCK-6 | Apply it to your own project (extra) | Multi-stage Dockerfile, compose with healthchecks and volumes | Clean-clone demo | M0, M9 |

### 10.11 Shopping Cart

| ID | Requirement | Implementation | Evidence | Stage |
|---|---|---|---|---|
| CART-1 | Add with quantity | `POST /cart/items` | API test | M5 |
| CART-2 | Change quantity or remove | `PATCH` and `DELETE /cart/items/:productId` | API test | M5 |
| CART-3 | View with current price and availability | `GET /cart` | API test | M5 |
| CART-4 | Checkout holds stock | `POST /cart/checkout` | Race suite | M5 |
| CART-5 | Never reach checkout unfulfillable | `canCheckout`, atomic reserve | Tests | M5 |
| CART-6 | No double sale of the last unit | Locked read (`FOR UPDATE`), then increment | Race suite | M5 |
| CART-7 | Seen price is paid price | `expectedPriceCents`, locked line price | Tests | M5 |
| CART-8 | No silent changes | Derived state, rule 2 | Tests | M5 |
| CART-9 | Situations 1–5 | Section 5 table | One test per situation | M5 |
| CART-10 | DFA document | Section 9 | `.docs/CART_DFA.md` | M4 |
| CART-11 | PoC code | Section 6 | `npm run test:race` | M5 |
| CART-12 | Review defense | Section 5 | Rehearsal | M9 |

### 10.12 Front end (not a PDP card)

| ID | Requirement | Implementation | Evidence | Stage |
|---|---|---|---|---|
| FE-1 | Monorepo and app scaffold | npm workspaces, Vite app in `fe/`, shadcn and Tailwind initialized | `npm run dev` starts both | M0 |
| FE-2 | Typed API client | Axios calls typed from `be/openapi.json` | `tsc` fails on a contract break | F1 |
| FE-3 | Register, login, session | `httpOnly` cookie, server errors per field | Demo | F1 |
| FE-4 | Catalog | Filter, sort, pagination in the URL | Demo | F1 |
| FE-5 | Product page | Live availability, add to cart | Demo | F1 |
| FE-6 | Cart line states | Section 7 state table | Component tests | F2 |
| FE-7 | Checkout blockers and `409` handling | Reasons shown per line | Component tests | F2 |
| FE-8 | Hold countdown, "Buy", expiry | Server-based countdown | Demo | F2 |
| FE-9 | Staff product management | Price, stock, discontinue, image upload | Demo | F3 |
| FE-10 | Two-customer race in the browser | Playwright with two contexts | E2E spec | F3 |
| FE-11 | Production container | Multi-stage build, nginx with SPA fallback | Compose demo | F3 |

### 10.13 Final demo, from a clean clone

1. `docker compose up`, then migrate and seed.
2. Open two browser windows as two customers, plus a staff window, and walk through the five situations in the UI.
3. Run the race suite, including the negative control, then the Playwright spec.
4. Show the worker releasing an expired hold in `job_runs`.
5. Show the cache hit rate, then stop Redis and show the API still working.
6. Register a user, show the welcome email, then the webhook event row.
7. Run `npm run coverage` and open `be/coverage/index.html`, then show the gate failing with `npm run coverage -- test/unit` (COV-5).

---

## 11. Risks

| Risk | Mitigation |
|---|---|
| **Mailjet's free plan caps sending at 200 emails a day** (6,000 a month). SendGrid, the first plan, has only a 60-day trial | Mailjet chosen for its permanent free plan (`MAIL_DFA.md`). Develop against Mailpit; the outbox retries a `429` |
| **Mailjet webhooks aren't signed** | Basic auth with a long secret, HTTPS, known message ids only, and an event can change only a delivery status (`MAIL_DFA.md` 1.5) |
| **Domain authentication needs a domain with DNS access** | Sort out a cheap domain or a subdomain you control before MAIL-9. Until then the sender is a single verified address, and emails may land in spam |
| **Webhooks need a public URL** | Use a tunnel such as cloudflared or ngrok during development |
| **Scope creep from the size of the project** | No payment provider (no Stripe or other): "Buy" confirms the hold and nothing is charged. No separate orders table, no shipping |
| **The comfortable front-end work crowds out the backend learning** | The client is limited to the section 7 pages. No visual polish, since there's no design to match, and each `F` milestone starts only after its API milestone is done |
| **Race test passes for the wrong reason** | Pool size rule and negative control from section 6 |
| **Flaky tests: pass alone, fail together or now and then** | Suites run one at a time on one database; compare SQL `now()` only with times the database wrote (the outbox bug in `COV-4.md` came from mixing clocks); run any new timer or concurrency test 10 to 15 times before calling it done |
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

This is the single record of what's finished. Each table lists the card's own items, word for word from the PDP card screenshots (`be-pdp-1.jpg` to `be-pdp-14.jpg`, next to the repo). [Section 10](#10-requirement-traceability) explains how each item is built here and what to show the reviewer, using the same IDs. A card item that bundles several steps is split into numbered parts such as `CART-9.1`.

Practical items come first, in roadmap order. Theory ("You should know" lists and the question-only cards) is listed at the end and answered in a separate file.

To compare your work against the guide, ask: **"Run the PDP progress check from section 13."**

### 13.1 Summary

| Card | Card # | Items | ✅ Done | 🟡 Partial | ⬜ Todo | % done | Milestones |
|---|---|---|---|---|---|---|---|
| [Code coverage](#139-code-coverage) | 11 | 10 | 10 | 0 | 0 | 100% | M3, M9 |
| [Cron Jobs](#1312-cron-jobs) | 1 | 7 | 7 | 0 | 0 | 100% | M7 |
| [PostgreSQL basics](#136-postgresql-basics) | 9 | 7 | 7 | 0 | 0 | 100% | M1 |
| [Setup express.js project](#134-setup-expressjs-project) | 15 | 10 | 9 | 0 | 1 | 90% | M0, M2, M3 |
| [Redis for caching](#1311-redis-for-caching) | 8 | 9 | 8 | 1 | 0 | 89% | M6 |
| [Express.js basics](#135-expressjs-basics) | 14 | 10 | 8 | 1 | 1 | 80% | M2, M7, M8 |
| [Testing basics](#138-testing-basics) | 12 | 15 | 12 | 0 | 3 | 80% | M3, M7, M8 |
| [Sequelize ORM](#137-sequelize-orm) | 10 | 24 | 18 | 5 | 1 | 75% | M2, M5, M9 |
| [Shopping Cart with Stock Awareness](#1310-shopping-cart-with-stock-awareness) | n/a | 20 | 15 | 2 | 3 | 75% | M4, M5, M9 |
| [Sendgrid/Mailjet integration](#1313-sendgridmailjet-email-provider-integration) | 2 | 9 | 6 | 0 | 3 | 67% | M8 |
| [Boot up project in Docker](#133-boot-up-project-in-docker) | 13 | 5 + 1 extra | 3 | 2 | 1 | 50% | M0, M9 |
| **All PDP cards** | | **127** | **103** | **11** | **13** | **81%** | |
| [Front end](#1314-front-end-not-a-pdp-card) (not a PDP card) | n/a | 16 | 5 | 9 | 2 | 31% | M0, F1, F2, F3 |

**% done** counts ✅ items only, so partial ones add nothing. Rows are sorted by it. Cards at 70% or more count as finished for the PDP. Below that bar (2026-11-30): Sendgrid/Mailjet at 67% (Mailjet, `MAIL_DFA.md`; one more item, such as MAIL-5, takes it to 78%), and Docker 50% (DOCK-2 and the Git clone in DOCK-3 take it to 83%). The front end is listed for completeness and isn't in the PDP total.

Auth (stage A of `AUTH_DFA.md` and the email outbox) is built, but it isn't a card of its own here. It counts only where it satisfies a card item above, and the notes say where.

### 13.2 Column meanings

| Column | Values |
|---|---|
| **Status** | ⬜ `todo`: nothing exists. 🟡 `partial`: started, or only some of it works; the note says what's missing. ✅ `done`: the item is implemented in this project, or its evidence file exists. ❌ `failing`: built, but its check or tagged test fails. ➖: covered by the row the note names |
| **% done** (13.1) | ✅ items divided by all items on the card, rounded. Partial items count as not done |
| **Stage** | The milestone by which the item must be finished |
| **Notes** | Where it's implemented, what's missing, or why it can't be checked from the code. "Evidence" names the file in `.docs/evidence/` that proves an item the code can't show |

### 13.3 Boot up project in Docker

Card 13. **Task:** Docker Quick Start. **Objective:** To install Docker, and run existing Docker projects.

| ID | Card item | Status | Stage | Notes |
|---|---|---|---|---|
| DOCK-1 | **Installation:** Install Docker on your local machine. You can find installation instructions for your specific operating system on the official Docker website: https://docs.docker.com/get-docker/ | ✅ done | M0 | Docker Desktop is installed: client and server 20.10.21, Compose v2.13.0 (`DOCK-4.md`) |
| DOCK-2 | **Hello World:** Verify that you see the "Hello from Docker!" message, indicating a successful Docker installation. | ⬜ todo | M0 | Can't be checked from the code. Run `docker run hello-world` and save the output. Evidence: `DOCK-2.md` |
| DOCK-3 | **Clone a Docker Project:** Find a simple Docker project on a version control platform like GitHub. Clone the project to your local machine using Git. | 🟡 partial | M0 | `my_store` is the Docker project used for DOCK-4 and DOCK-5, but it was written here, not cloned. Missing: an actual `git clone` of a compose project from GitHub (a small third-party one, or `my_store` once it has a remote) and `DOCK-3.md` naming it |
| DOCK-4 | **Run the Docker Project:** Navigate to the root directory of the cloned Docker project using the terminal or command prompt. Look for a docker-compose.yml file or instructions on how to run the project. Use the appropriate commands (usually docker-compose up) to start the Docker containers defined in the project. | ✅ done | M0 | Shown on `my_store`: `docker compose --profile api up -d` starts Postgres, Redis and the API, all three healthy. The first run crashed on a stale API image, fixed with `--build`. Evidence: `DOCK-4.md` |
| DOCK-5 | **Access the Project:** Once the Docker containers are running, access the project in a web browser or through any specified endpoints. Confirm that the application or service provided by the Docker project is working as expected. | ✅ done | M0 | Shown on `my_store`: `/health` answers `ok` with `database: up`, Swagger UI loads, a products request reads Postgres, and `psql` and `redis-cli` answer inside their containers. Evidence: `DOCK-5.md` |
| DOCK-6 | *Extra, not on the card:* apply it to your own project | 🟡 partial | M0, M9 | `be/Dockerfile` (multi-stage: `dev`, `prod`) and `docker-compose.yml` with healthchecks and volumes exist. Missing: the `fe` image (FE-11) and the clean-clone demo |

### 13.4 Setup express.js project

Card 15. You should be able to:

| ID | Card item | Status | Stage | Notes |
|---|---|---|---|---|
| SET-1 | create and initialize a basic Express.js application | ✅ done | M0 | `be/src/app/create-app.js` builds the app; only `server.js` calls `listen` |
| SET-2 | install and configure Express.js using npm | ✅ done | M0 | Workspace scripts in `package.json`, `.env.example`, `config/env.js` |
| SET-3 | create and organize API routes | ✅ done | M2 | One router per module under `/api/v1` (`app/routes.js`): `auth`, `admin/users`, `products`, `staff/products`, `cart`, `reservations` |
| SET-4 | handle HTTP request and response objects | ✅ done | M2 | Controllers read params, validated body and cookies, and set status codes and cookies (`modules/auth/auth.controller.js`) |
| SET-5 | create controller functions and connect them to routes | ✅ done | M2 | Routes → controllers → services in `auth` and `admin-users` |
| SET-6 | configure and use global middlewares | ✅ done | M2 | `requestId`, `requestLogger`, `helmet`, `cors` and the CSRF checks in `app/create-app.js` |
| SET-7 | parse JSON request bodies and handle request validation basics | ✅ done | M2 | `express.json({ limit: "100kb" })`, `validate()` with `middleware/fields.js`; malformed JSON answers `400 INVALID_JSON` |
| SET-8 | run and test the application locally | ✅ done | M0, M3 | `npm run dev` runs both apps; `npm test` runs the Vitest suites against `my_store_test` (292 passing in 20 files on 2026-11-28), `npm run coverage` adds the coverage gate |
| SET-9 | debug common routing and middleware issues | ⬜ todo | M2 | A learning item the code can't show. Reproduce a routing or middleware bug and its fix. Evidence: `SET-9.md` |
| SET-10 | configure basic API documentation using Swagger | ✅ done | M2 | swagger-jsdoc reads the `@openapi` block above each route; Swagger UI at `/api/docs`, raw document at `/api/openapi.json` (`modules/docs/`, off in production unless `API_DOCS=true`). `npm run openapi:export -w be` writes `be/openapi.json`. Every route has its block, catalog and cart included; `be/openapi.json` re-exported on 2026-11-15 |

### 13.5 Express.js basics

Card 14. You should be able to:

| ID | Card item | Status | Stage | Notes |
|---|---|---|---|---|
| EXP-1 | create and use custom Express.js middlewares | ✅ done | M2 | `middleware/`: `require-auth`, `require-role`, `request-id`, `require-json-body`, `require-trusted-origin`, `rate-limit`, `no-store`, `validate-id-param`, `multipart` |
| EXP-2 | understand middleware execution order and request flow | 🟡 partial | M2, M8 | The order is deliberate and commented in `app/create-app.js` (request id → logger → helmet → CORS → CSRF → JSON → routes → 404 → errors). The raw-body webhook route before `express.json()` (M8) completes it. "Understand" is also a theory point |
| EXP-3 | validate request data using middleware-based validation libraries | ✅ done | M2 | express-validator chains through `validate()`; `400` with per-field `fields` |
| EXP-4 | configure and use centralized error handling | ✅ done | M2 | One 4-argument `errorHandler` (`middleware/error-handler.js`); Express 5 forwards async rejections |
| EXP-5 | handle and format API errors consistently | ✅ done | M2 | `AppError` and one `{ error: { code, message } }` shape, including `404`, `413` and `503` |
| EXP-6 | configure CORS using the cors package | ✅ done | M2, F1 | `cors` with the `CORS_ORIGINS` allowlist and `credentials: true`; `fe` calls it from port 3000 |
| EXP-7 | upload and process files using libraries like multer | ✅ done | M2 | `POST /staff/products`: multer in memory with count and size limits, magic-byte check, `sharp` re-encode to WebP at two sizes with metadata dropped (`middleware/multipart.js`, `shared/images/`, ITEMS_DFA). `test/unit/images.test.js`, `test/integration/catalog.test.js` |
| EXP-8 | serve static files in an Express.js application | ✅ done | M2 | `/uploads` through `express.static`, year-long immutable cache, `Cross-Origin-Resource-Policy: same-site` so `fe` can show pictures (`create-app.js`). Tested in `catalog.test.js` |
| EXP-9 | configure and use template engines | ✅ done | M2, M7 | EJS (`app.set("view engine", "ejs")`, `be/views/`): the staff dashboard at `/staff/dashboard` (`modules/dashboard/`), with a partial for the shared head, escaped output, a 15-second refresh and no scripts, so Helmet's CSP is unchanged. A signed-out browser gets a sign-in page (`401`), a customer a staff-only page (`403`). Shows cache and Redis stats, job runs, stock and sales. Tested in `test/integration/dashboard.test.js` |
| EXP-10 | debug common middleware and request processing issues | ⬜ todo | M2 | A learning item the code can't show. Evidence: `EXP-10.md` |

### 13.6 PostgreSQL basics

Card 9. Should know:

| ID | Card item | Status | Stage | Notes |
|---|---|---|---|---|
| PG-1 | Creating tables/databases | ✅ done | M1 | In the app: 13 raw SQL migrations (`be/db/migrations`) create every table, with identity keys, composite primary keys, `CHECK`s (`products_reserved_check` is the oversell backstop), a unique expression index (`lower(name)`), partial indexes (`reservations_one_pending_per_user_idx`), and `ALTER TABLE … ADD COLUMN` with a default (`add-catalog-columns`, `add-is-top`). The database itself: `test/global-setup.mjs` runs `CREATE DATABASE` for `my_store_test` |
| PG-2 | Populating and querying tables | ✅ done | M1 | Inserting: `INSERT … ON CONFLICT DO NOTHING` (`Cart.lockForUser`), `INSERT … RETURNING` (checkout's reservation), `bulkCreate` (reservation items), the seeders. Querying: the products list (filters, a created-date range, sorting with an id tie-break, `LIMIT`/`OFFSET` plus a count, `catalog.service.js`), the admin user search (`ILIKE` with `%` and `_` escaped, `admin-users.service.js`), and raw `SELECT`s that compare with the database clock (`expires_at > now() AS live`) |
| PG-3 | Table joins | ✅ done | M1 | Joins written through Sequelize `include`, checked by query-count tests: the products list `LEFT JOIN`s the cover, with the scope in the `ON` clause so there's one row per product (`catalog.service.js`); the cart view (cart → lines → products); order lines (reservation → items → product); and the card's exact case, carts with products and users, in `notifyDiscontinued` (`cart.service.js`: lines → cart → user, plus product). Plus a correlated subquery for `imageCount`. No hand-written `JOIN` in app code |
| PG-4 | Foreign keys | ✅ done | M1 | 12 foreign keys in the migrations. `CASCADE`: sessions, auth tokens, carts, cart lines, product images, reservation items. `RESTRICT`: `cart_items.product_id` and `reservation_items.product_id` (items are discontinued, never deleted), and `reservations.user_id`, which is why account deletion anonymizes the user instead of deleting the row (`auth.service.js`). `SET NULL`: `audit_events`, `email_outbox`. Tested: deleting an account deletes the cart, and its lines cascade (`checkout.test.js`). Not tested: a `RESTRICT` refusal, since no code path deletes a product |
| PG-5 | Aggregate functions | ✅ done | M1 | The staff dashboard's reports in hand-written SQL (`dashboard.service.js`): units held per product (`SUM`, `COUNT(DISTINCT)`, `GROUP BY`), revenue in total and per store day (`SUM(quantity * unit_price)`, `FILTER`, `date_trunc … AT TIME ZONE`), discontinued items still in carts (`LEFT JOIN`, `GROUP BY`, `HAVING COUNT(…) > 0`), and per-job run stats (`AVG`, `MAX`, `COUNT … FILTER`). Each checked against factory-built rows in `dashboard.test.js`. Before this, the app used `count` only (`findAndCountAll`, `CartItem.count`, the correlated `imageCount`) |
| PG-6 | Updates/deletions | ✅ done | M1 | Relative updates under a row lock (`UPDATE products SET on_hand = on_hand + :n, reserved = reserved + :m`, `changeStock` in `reservations.service.js`); the outbox claim (`UPDATE … WHERE id IN (SELECT … FOR UPDATE SKIP LOCKED) RETURNING`); status changes (reservations, roles); account anonymization. Deletes: cart lines, carts (lines cascade), sessions and tokens. The "look before you change" habit appears as lock-then-check: `SELECT … FOR UPDATE`, then validate, then `UPDATE` |
| PG-7 | Transactions | ✅ done | M1 | Every multi-step write runs in `sequelize.transaction` (checkout, cart writes, auth, role changes, item create with pictures). Rows are locked with `FOR UPDATE` in id order (`lockProducts`, `User.lockActiveAdmins`), and claimed with `FOR UPDATE SKIP LOCKED` (sweeper, outbox). A throw rolls back everything. Proven concurrently by `test/race` (50 customers for 10 units; a failing line holds nothing; opposite-order carts don't deadlock; two sweeps release each hold once). |

### 13.7 Sequelize ORM

Card 10. You should be able to:

| ID | Card item | Status | Stage | Notes |
|---|---|---|---|---|
| SEQ-1 | setup and configure Sequelize ORM in a Node.js project | ✅ done | M2 | `config/database.js`, `be/.sequelizerc`, `models/index.js` |
| SEQ-2 | connect Sequelize to PostgreSQL or MySQL databases | ✅ done | M2 | `server.js` calls `authenticate()` at startup; `/health` reports `database: up` or `down` |
| SEQ-3 | structure models and database entities in a maintainable way | ✅ done | M2 | One file per model; associations wired in `models/index.js` |
| SEQ-4 | create models and define model fields | ✅ done | M2 | `User`, `Session`, `AuditEvent`, `AuthToken`, `EmailOutbox`, `Product`, `ProductImage`, `Cart`, `CartItem`, `Reservation`, `ReservationItem` |
| SEQ-5 | perform CRUD operations using Sequelize models | ✅ done | M2 | Create, read, update and delete in the auth and admin services (account deletion destroys the user's sessions and anonymizes the user). The catalog creates and lists products (`catalog.service.js`); editing them comes with the next DFA |
| SEQ-6 | build filtered, paginated, and sorted database queries | ✅ done | M2 | `GET /admin/users`: search and role filter, a fixed newest-first order, `limit` and `offset` (`admin-users.service.js`). `GET /products` and `GET /staff/products`: status and created-date filters, sorting by `sortingParameter` (`createdAt`, `price`) and `sortingValue` (`ASC`, `DESC`) with an `id` tie-break in the same direction (`querySorting()` in `middleware/fields.js`), pagination (`catalog.service.js`) |
| SEQ-7 | define and use model relationships correctly | ✅ done | M2 | Auth models, plus `Product`, `Cart`, `CartItem`, `Reservation` and `ReservationItem`, with `belongsToMany` between carts and products through `cart_items`. `GET /cart` and reservation loading query through them. `Product` `hasMany` `ProductImage`, and `hasOne` `cover` through an association scope |
| SEQ-8 | fetch related data efficiently using eager loading | ✅ done | M5 | `GET /cart` loads lines with their cart and product in one query, and reservations load items with their products (`cart.service.js`, `reservations.service.js`). Each cart line and each product list row joins its cover picture in the same query |
| SEQ-9 | understand and avoid simple N+1 query problems | 🟡 partial | M5 | Query-count test: `GET /cart` is 2 queries for 1 line and for 20 (`test/integration/cart.test.js`), and `GET /products` is 2 for any page size (`catalog.test.js`). Missing: the N+1 version written first, for the before and after |
| SEQ-10 | create and manage reusable model scopes | ✅ done | M2, M7 | `defaultScope` and `withSecrets` on `User`, scopes on `AuthToken`, `active` and `inStock` on `Product`, `pending` and `expiredHolds` on `Reservation` |
| SEQ-11 | add model-level validation and understand its limitations | ✅ done | M2, M5 | Validators on every model, backed by `CHECK` constraints. A raw `UPDATE` skips the validators and is stopped by `products_reserved_check` (`test/integration/cart.test.js`) |
| SEQ-12 | use getters, setters, and virtual fields | 🟡 partial | M2 | Email-normalizing setter and `password` virtual on `User`, `availableQuantity` virtual on `Product`. Missing: a getter on a stored column (price getter on products) |
| SEQ-13 | use lifecycle hooks for common business logic | ✅ done | M2 | `beforeSave` hashes the password (`models/user.js`) |
| SEQ-14 | create and use raw SQL queries when needed | ✅ done | M5 | The outbox claim query, and the reservation's locked `SELECT … ORDER BY id FOR UPDATE` and stock `UPDATE`s (`modules/reservations/reservations.service.js`) |
| SEQ-15 | setup and configure sequelize-cli | ✅ done | M2 | `db:migrate`, `db:seed`, `db:reset`; checked on an empty database on 2026-11-14 |
| SEQ-16 | create and run migrations safely | ✅ done | M2, M9 | Each migration is raw SQL in a transaction; up, undo all and up again checked on 2026-11-14, and the catalog migrations undone and redone on 2026-11-15. CI runs it in M9 |
| SEQ-17 | rollback and troubleshoot failed migrations | 🟡 partial | M2 | `db:migrate:undo` works. Missing: a deliberately failed migration, `SequelizeMeta` inspected, and the recovery. Evidence: `SEQ-17.md` |
| SEQ-18 | create indexes and foreign keys through migrations | ✅ done | M2, M5 | Foreign keys, unique constraints and partial indexes in the auth migrations, plus the partial unique index on pending holds, the composite cart line key, and the catalog's unique `lower(name)` and list indexes (`20261115*` migrations) |
| SEQ-19 | modify existing tables and columns using migrations | 🟡 partial | M2 | `add-catalog-columns-to-products` adds a column with a default and three indexes to `products`, and undoes them. A backfill and a column rename are still to do |
| SEQ-20 | use transactions for multi-step database operations | ✅ done | M5 | Managed transactions in the auth, session and admin services, and around checkout, where `reserveCart()` runs in the caller's transaction |
| SEQ-21 | configure environment-based database connections | ✅ done | M2 | `development`, `test` (`my_store_test`) and `production`, chosen by `NODE_ENV` |
| SEQ-22 | understand basic connection pooling concepts | 🟡 partial | M5 | Pool configured through `DB_POOL_MAX`. Missing: the exhaustion experiment. Evidence: `SEQ-22.md` |
| SEQ-23 | log and inspect generated SQL queries for debugging | ✅ done | M2 | `DB_LOGGING=true` prints each statement with `benchmark` timing |
| SEQ-24 | debug common ORM, migration, and query performance issues | ⬜ todo | M9 | `EXPLAIN ANALYZE` before and after an index. Evidence: `SEQ-24.md` |

### 13.8 Testing basics

Card 12. Tag each test with its ID (see the conventions below).

| ID | Card item | Status | Stage | Notes |
|---|---|---|---|---|
| TEST-1 | 1. Learn the Basics of Unit Testing — Read about what unit testing is and its importance. | ⬜ todo | M3 | A reading item the code can't show; notes go in the theory file. Practised through TEST-3 |
| TEST-2 | 2. Get Familiar with a Testing Framework — Set up a basic project with Mocha/Chai or Jest. | ✅ done | M3 | Vitest 5 with `be/vitest.config.mjs`. `npm test` and `npm run test:race` from the root |
| TEST-3.1 | 3. Practice Writing Test Cases — Write test cases for basic JavaScript functions. | ✅ done | M3 | `evaluateLine()` as a decision table (`be/test/unit/evaluate-line.test.js`) |
| TEST-3.2 | Use assertions in Mocha/Chai or Jest. | ✅ done | M3 | Vitest's `expect`, Chai style, throughout `be/test` |
| TEST-4.1 | 4. Understand Mocking and Stubbing — Learn about mocking with libraries like Sinon.js. | ⬜ todo | M3 | A reading item (Sinon's ideas carry over to `vi`); practised through TEST-4.2 |
| TEST-4.2 | Practice replacing real dependencies with mocks or stubs. | ✅ done | M3, M7 | DNS resolver stubbed on `Resolver.prototype` (`test/unit/email-domain.test.js`), a stub email transport and Postgres outages (`ConnectionError`) for the outbox and sweeper (`test/integration/background-jobs.test.js`), `vi.spyOn` on models for `500`/`503` (`security.test.js`). Fake timers: `Date` for refresh-token grace, sliding and absolute expiry (`auth.test.js`), the DNS cache and email backoff; `setInterval` for the sweeper and outbox poller. `vi.spyOn` on the Redis client (a failing read, a refused invalidation) in `catalog-cache.test.js` |
| TEST-5 | 5. Learn to Test Asynchronous Code — Write tests for asynchronous functions (callbacks, promises, async/await). | ✅ done | M3 | async/await and promises throughout, including `Promise.allSettled` races. Callbacks in `be/test/integration/callback-style.test.js`: Supertest's `.end(callback)`, Express `next()`, multer's callback inside `acceptImages`, each wrapped in a Promise (Vitest has no `done`) |
| TEST-6.1 | 6. Get Started with Basic API Testing — Learn to use Supertest for testing Express.js routes. | ✅ done | M3 | Supertest on `createApp()`, signed in through a test JWT (`be/test/helpers/api.js`) |
| TEST-6.2 | Create simple tests for RESTful API endpoints. | ✅ done | M3 | Every endpoint: auth stage A and B (`auth.test.js`, `auth-email-flows.test.js`), `/admin/users` (`admin-users.test.js`), cart, checkout, reservations, catalog, `/health`, following AUTH_DFA section 8 |
| TEST-6.3 | *Libraries:* **Chai-HTTP:** For HTTP assertions with Chai. | ✅ done | M3 | `be/test/integration/chai-http.test.js`: `/health` and `/auth/login` with `to.have.status`, `to.have.header`, `to.have.cookie`, and an agent, with a Supertest comparison table in the header. `chai-http` 5 is ESM-only, so it's loaded with `await import()` and plugged into Vitest's global `chai` |
| TEST-7.1 | 7. Work with Test Databases Using Sequelize — Understand the basics of integrating Sequelize with a test environment. | ⬜ todo | M3 | Partly reading; shown by TEST-7.3 |
| TEST-7.2 | Set up a separate test database configuration in Sequelize. | ✅ done | M3 | `be/test/global-setup.mjs` creates `my_store_test` if it's missing and migrates it before every run |
| TEST-7.3 | Write tests that interact with the database using Sequelize. | ✅ done | M3 | Integration and race tests run on real Postgres. Tables are truncated before each test |
| TEST-8 | *Libraries:* **Faker.js:** For generating fake data for tests. | ✅ done | M3 | `be/test/factories`: Faker names, emails and product names for users, products, cart lines, holds and one-time tokens. Seeded (`FAKER_SEED`, default 12), so a failure reproduces with the same data |
| TEST-9 | *Libraries:* **Nock:** For mocking HTTP requests. | ✅ done | M8 | `test/integration/mailjet.test.js`: Nock answers for `api.mailjet.com` with success, `400` (permanent), `401`, `403`, `429`, `5xx` (retried) and a delayed reply (timeout), checking the request body and the Basic auth header; through the outbox too. `nock.disableNetConnect()` keeps any test from reaching Mailjet. Nock 15 is ESM-first, so it's `require("nock").default` |
| — | *Libraries:* **Sinon.js:** For creating spies, stubs, and mocks in tests. | ➖ | M3 | Covered by TEST-4.2, with `vi` in place of Sinon |
| — | *Libraries:* **Supertest:** For testing HTTP endpoints. | ➖ | M3 | Covered by TEST-6.1 and TEST-6.2 |
| — | *Libraries:* **Sequelize:** For ORM-based database interactions. | ➖ | M3 | Covered by TEST-7.3 |

### 13.9 Code coverage

Card 11. You should be able to:

| ID | Card item | Status | Stage | Notes |
|---|---|---|---|---|
| COV-1 | generate code coverage reports using tools like nyc or Jest | ✅ done | M3 | `npm run coverage` (`vitest run --coverage`, V8 provider) from the root or `be` |
| COV-2 | configure coverage collection in a Node.js project | ✅ done | M3 | `coverage` in `be/vitest.config.mjs`, with `include: ["src/**/*.js"]` so untested files count |
| COV-3 | read and analyze coverage reports | ✅ done | M3 | Baseline 73/60/70/75 (statements, branches, functions, lines) and what it said; 98/91/99/99 after. Evidence: `COV-3.md` |
| COV-4 | identify untested or weakly tested areas of code | ✅ done | M9 | Remaining gaps ranked by risk, the ones already fixed, and what coverage can't see. Evidence: `COV-4.md` |
| COV-5 | configure minimum coverage thresholds | ✅ done | M3 | Lines, statements and functions 85, branches 80, in `coverage.thresholds`. The gate passing, and failing with exit code 1 on the unit tests alone. Evidence: `COV-5.md` |
| COV-6 | exclude unnecessary files from coverage reports | ✅ done | M3 | `include` covers `src` only (no migrations, seeders or tests); `exclude` drops `server.js`, `config/**` and `modules/docs/**` |
| COV-7 | use HTML and LCOV coverage reports | ✅ done | M3, M9 | `be/coverage/index.html` and `be/coverage/lcov.info` on every run (gitignored). CI uploading LCOV comes with M9's pipeline |
| COV-8 | improve coverage without writing meaningless tests | ✅ done | M5, M9 | Removing `FOR UPDATE` leaves a happy-path test passing at identical coverage, while the race suite fails. Evidence: `COV-8.md` |
| COV-9 | understand how mocking can affect coverage results | ✅ done | M9 | The sweeper with and without outage stubs (62% → 100% lines), and the email module with a stub transport against real flows. Evidence: `COV-9.md` |
| COV-10 | debug situations where coverage is incorrectly reported | ✅ done | M9 | Without `include` the unit tests report 88% instead of 12%; migrations run in a child process report 0%. Evidence: `COV-10.md` |

### 13.10 Shopping Cart with Stock Awareness

The core feature. *Design the backend for a shopping cart on an e-commerce site. Customers add products to their cart, change quantities, and proceed to checkout. Stock levels change constantly — other customers are buying, staff are restocking, items get discontinued. The cart must behave honestly about what the customer can actually buy.*

**13.10.1 What it must support**

| ID | Card item | Status | Stage | Notes |
|---|---|---|---|---|
| CART-1 | Customer adds a product to their cart with a chosen quantity. | ✅ done | M5 | `POST /cart/items`, refused above availability. Tests in `be/test/integration/cart.test.js` |
| CART-2 | Customer changes the quantity of a cart item, or removes it. | ✅ done | M5 | `PATCH` and `DELETE /cart/items/:productId`, always the caller's own cart. Increases checked, decreases always allowed |
| CART-3 | Customer views their cart with current prices and current availability. | ✅ done | M5 | `GET /cart` with line state, availability and the price notice, worked out on every read |
| CART-4 | Customer initiates checkout — the cart turns into something that holds stock for payment. | ✅ done | M5 | `POST /cart/checkout` creates a 15-minute reservation. "Buy" confirms it, with no payment provider |

**13.10.2 What must always be true**

| ID | Card item | Status | Stage | Notes |
|---|---|---|---|---|
| CART-5 | The cart never lets the customer reach checkout with a quantity the store cannot fulfill. | ✅ done | M5 | `canCheckout`, and the locked check refuses anyway with `409 CHECKOUT_BLOCKED` |
| CART-6 | Two customers cannot both successfully buy the last unit of a product. | ✅ done | M5 | Products locked in id order (`FOR UPDATE`), then incremented, with the `CHECK` behind it. Proven by CART-11.1 |
| CART-7 | The price the customer sees in their cart at checkout is the price they will pay. | ✅ done | M5 | `expectedPriceCents` compared on the locked row, line price locked in the reservation. A price saved just before the click gets `PRICE_CHANGED` |
| CART-8 | A cart never silently drops or modifies an item without telling the customer. | ✅ done | M5 | Line state is derived on read; only the customer's requests and a purchase change lines |

**13.10.3 Specific situations your design must explicitly address**

| ID | Card item | Status | Stage | Notes |
|---|---|---|---|---|
| CART-9.1 | A customer added 3 units of a product yesterday. Today only 1 unit remains in stock. What does their cart look like when they open it this morning? | ✅ done | M5 | Line stays at 3, `INSUFFICIENT_STOCK`, checkout blocked. End-to-end test in `be/test/integration/checkout.test.js` |
| CART-9.2 | Two customers each have the last unit of a product in their cart. One clicks checkout first. What happens to the second customer, and when do they find out? | ✅ done | M5 | One reservation; the other gets `409` with `HELD_BY_OTHERS`, and the unit returns when the hold ends. Race suite and end-to-end test |
| CART-9.3 | A product's price changed from $50 to $60 while it was sitting in a customer's cart. What price do they see, and what price do they pay? | ✅ done | M5 | Sees $60 with $50 noted, buys at $60; a stale price gets `409 CHECKOUT_BLOCKED` with `PRICE_CHANGED`. End-to-end test, and checked in the browser |
| CART-9.4 | A product is discontinued by staff. It exists in 8 active carts. What happens to those carts and to the customers who own them? | 🟡 partial | M5 | Cart side done and tested: lines blocked, pending holds still bought, one `cart-changed` email per owner queued by `notifyDiscontinued` in the caller's transaction. Missing: the staff status change that calls it (the items editing DFA) |
| CART-9.5 | A customer leaves their cart open for 6 weeks. What state is it in when they come back? | ✅ done | M5 | Intact and recalculated; carts never expire. End-to-end test |

**13.10.4 Deliverables**

| ID | Card item | Status | Stage | Notes |
|---|---|---|---|---|
| CART-10 | DFA document following the COAX template (coaxsoft.github.io/coax_dfa). Skip sections that genuinely don't apply, but explain in the document why — don't just omit. | 🟡 partial | M4 | Drafted in `.docs/CART_DFA.md` with all eight sections, plus `cart-c4-context.puml` and `cart-c4-container.puml`. Missing: the rendered C4 images and a backend colleague's review before M5 |
| CART-11 | Proof-of-concept code — a small runnable implementation of the checkout reservation step: the moment when a cart stops being a wishlist and starts holding actual stock. | ✅ done | M5 | `be/src/modules/reservations/`, run with `npm run test:race` (15 tests) |
| CART-11.1 | The PoC must demonstrate two customers attempting to reserve the same last unit at the same time — one succeeds, the other gets a clear, specific response. | ✅ done | M5 | Pool of 60, asserted by the suite. Passed 10 runs in a row on 2026-11-15 and again on 2026-11-28 |
| CART-11.2 | Include the data layer, the reservation logic, and tests that prove the two-customer race produces the right outcome on both sides. | ✅ done | M5 | Migrations, `reservations.service.js`, the eight tests in section 6, the negative control, and the "Buy" and sweep races (`be/test/race`) |

**13.10.5 What you must defend in review**

| ID | Card item | Status | Stage | Notes |
|---|---|---|---|---|
| CART-12.1 | Your handling of situation 2 against the objection "just subtract stock when they add to cart." | ⬜ todo | M9 | A rehearsal the code can't show. Evidence: `CART-12.md` |
| CART-12.2 | Your handling of situation 3 against the objection "always charge whatever the current price is." | ⬜ todo | M9 | Evidence: `CART-12.md` |
| CART-12.3 | Your handling of situation 1 against the objection "let them try and fail at checkout." | ⬜ todo | M9 | Evidence: `CART-12.md` |

### 13.11 Redis for caching

Card 8. The card is tagged Develop but lists only questions, so each question is answered by building something here; the written answers go in the theory file.

| ID | Card item | Status | Stage | Notes |
|---|---|---|---|---|
| REDIS-1 | What is Redis, and how is it typically used for caching purposes? | ✅ done | M6 | Cache-aside on `GET /products` and `GET /products/:id` (`shared/cache`, `modules/catalog/catalog.public.js`, REDIS_DFA): read Redis, on a miss read Postgres and store with a TTL. Entries hold the public JSON without `available`, which is merged in from Postgres on every hit. `X-Cache: HIT \| MISS \| BYPASS`. `catalog-cache.test.js` |
| REDIS-2 | Can you explain how Redis operates as an in-memory data store, and why this makes it a good choice for caching? | ✅ done | M6 | `npm run bench:redis -w be`: one page from Redis in 0.95 ms against 3.2 ms from Postgres (22.8 ms for a deep page), with the same 0.7 to 0.8 ms Docker round trip under both. Evidence: `REDIS-2.md` |
| REDIS-3 | How does using Redis for caching improve the performance of an application? | ✅ done | M6 | `npm run bench -w be` before and after, on demo data and 20,000 products: list hits take about 3.8 ms whatever the page or sort (deep pages were 25.8 ms), and throughput on deep pages went from 106 to 1,028 req/s (p50 443 → 47 ms). The trade-offs too: about 1 ms slower per request on 27 products, and a slower product page for one customer. Why: a hit makes two round trips (Redis, then live stock from Postgres), like the old page-1 read (page, then count), and through Docker Desktop each trip costs 0.75 to 0.9 ms with no work at all; Redis wins only where it skips real query work. Evidence: `REDIS-3.md`, with the per-part breakdown |
| REDIS-4 | How do you handle cache eviction in Redis? What strategies does Redis provide for this? | ✅ done | M6 | `allkeys-lru` at 64 MB with no persistence (compose). `npm run redis:demo -w be -- eviction` shrank `maxmemory`: 1,662 keys evicted, a cached page evicted and refilled, no request failed. The policies compared. Evidence: `REDIS-4.md` |
| REDIS-5 | Can you explain what cache hit and cache miss are, and how these concepts apply when using Redis for caching? | ✅ done | M6 | `X-Cache` per response; hit and miss counters per kind in a Redis hash shared by every process, with the hit ratio on the staff dashboard next to Redis's own `keyspace_hits`. Tested (`catalog-cache.test.js`, `dashboard.test.js`) |
| REDIS-6 | How can you ensure data consistency between your primary database and the Redis cache? | ✅ done | M6 | A generation key incremented in `transaction.afterCommit` (awaited, so staff's response comes after it), which also closes the cache-aside race; a 60 s TTL as the backstop; an increment after every reconnect; stock never cached. Tests: create, pick-top-item, rollback, the race with a delayed load, a missing generation |
| REDIS-7 | How do you handle situations where the Redis cache becomes full or runs out of memory? | ✅ done | M6 | `npm run redis:demo -w be -- oom` with `noeviction`: writes refused with `OOM`, reads still `HIT` (the read script is `no-writes`), misses answered from Postgres, and the invalidation refused, which is why compose uses `allkeys-lru`. Evidence: `REDIS-7.md` |
| REDIS-8 | Can you discuss some of the potential drawbacks or challenges of using Redis for caching? | ✅ done | M6 | Redis down → Postgres with `BYPASS`, `/health` `200 cache: down`, the outage logged once, writes still succeed (tested). The stampede: concurrent misses share one load (tested). Noted in REDIS_DFA 1.4: stale reads bounded by the TTL, key-space pollution, cache penetration, extra round trips |
| REDIS-9 | How would you monitor the performance of a Redis cache and identify when it's necessary to scale or modify your caching strategy? | 🟡 partial | M6 | The staff dashboard shows hit ratios, memory against `maxmemory`, the policy, evicted and expired keys, ops per second and this process's fallbacks (tested in `dashboard.test.js`); REDIS-7.md says what to change when. Missing: the screenshot under load. Evidence: `REDIS-9.png` |

### 13.12 Cron Jobs

Card 1. The design is in `CRON_DFA.md`, partly built. You should be able to:

| ID | Card item | Status | Stage | Notes |
|---|---|---|---|---|
| CRON-1 | create and configure cron jobs in a Node.js application | ✅ done | M7 | `src/worker.js`, a second entry point with no HTTP port, and the job registry `src/jobs/index.js` (`{ name, run }` per job). `npm run dev` starts it with the API and the front end; compose has a `worker` service (`api` profile) |
| CRON-2 | schedule recurring tasks using packages like cron or node-cron | ✅ done | M7 | The `cron` package (4.4.0, `CronJob.from`) in `src/jobs/scheduler.js`. One job so far, `pick-top-item`: daily at 00:00 Kyiv time, a random active, in-stock product becomes the one top item (`catalog.pickTopItem`, `pick-top-item.test.js`). The other three jobs of section 8.1 are planned in `CRON_DFA.md` |
| CRON-3 | configure execution frequency using cron expressions | ✅ done | M7 | Six-field expressions per job in the environment (`CRON_PICK_TOP_ITEM`), plus `STORE_TIMEZONE`; `config/cron.js` validates both when the worker starts and names the bad variable (`cron-config.test.js`) |
| CRON-4 | start, stop, and test cron jobs locally | ✅ done | M7 | `npm run dev:worker`; `CRON_ENABLED=false` schedules nothing; `npm run job -- <name>` runs one job by hand (exit 0, 1 or 2); SIGTERM stops the ticks and waits up to 25 s for running jobs. Checked by hand on 2026-11-24 and in `worker.test.js` |
| CRON-5 | log and debug cron job execution | ✅ done | M7 | Every run is a `job_runs` row: trigger, status (`running`, `succeeded`, `skipped`, `failed`), start, finish and duration from the database clock, items, details, and the error message cut to 2,000 characters. Log lines carry the run id. A database outage is logged once (`worker.test.js`). The staff dashboard shows the latest 20 runs and, per job over 7 days, runs, failures, skips and average and longest duration |
| CRON-6 | prevent simple duplicate or overlapping executions | ✅ done | M7 | `waitForCompletion` skips a tick while the last run is going; a Postgres advisory lock per job makes a second process's run `skipped` (tested with two at once, and with the lock held from another session); `pickTopItem` also queues concurrent calls, and `products_one_top_idx` allows one top item whatever runs. The sweep and outbox keep `FOR UPDATE SKIP LOCKED` |
| CRON-7 | troubleshoot common scheduling and timezone issues | ✅ done | M7 | `timestamptz` throughout, an explicit zone (`Europe/Kyiv`), and DST tests that compute the package's real next runs across both 2026 change days (`cron-config.test.js`). They found that `cron` 4.4.0 runs a 04:xx job twice on the autumn day and moves 03:00 to 04:00 in spring, so daily jobs avoid 03:00 to 04:59 |

### 13.13 Sendgrid/Mailjet (email provider) integration

Card 2.

| ID | Card item | Status | Stage | Notes |
|---|---|---|---|---|
| MAIL-1 | Sign up for Sendgrid/Mailjet and Generate an API key for email sending. | ✅ done | M8 | Mailjet account created, sender verified, key and secret in `.env` (2026-11-28), which is git-ignored and never shown. The evidence that the key exists and works is what it sent: Mailjet's Send API accepts only a request signed with a valid key, and the emails arrived (`MAIL-2.png`, `MAIL-4.png`, `MAIL-6.png`, outbox rows `sent` with Mailjet's message UUID). Mailjet keys have no scopes, so it isn't a send-only key (`MAIL_DFA.md`) |
| MAIL-2 | Integrate Sendgrid/Mailjet API with your app using its SDK. | ✅ done | M8 | `transports/mailjet.transport.js`: `node-mailjet`, Send API v3.1, `CustomID` = outbox id, tracking off, `400` permanent and everything else retried by the outbox, `MessageUUID` stored (numeric `MessageID`s lose precision in JSON). `EMAIL_TRANSPORT=mailjet`, checked at start-up. Tested with Nock (`mailjet.test.js`). The app's own flows send through it too (`EMAIL_TRANSPORT=mailjet` in `.env` since 2026-11-30): a verify-email rendered by the app was received (`MAIL-2.png`, outbox row 53 `sent` through `mailjet`) |
| MAIL-3 | Send a test email to your own address. | ✅ done | M8 | `npm run email:test -w be -- you@example.com [--template welcome\|cart-changed]` queues through `enqueueEmail`, flushes, prints the outbox row (`test-email.service.js`, tested). Sent for real on 2026-11-28 with `EMAIL_TRANSPORT=mailjet`: outbox row 48 `sent` on the first attempt with Mailjet's message id; it arrived in Gmail's spam folder, as expected for a `gmail.com` sender relayed by Mailjet until MAIL-9. Evidence: `MAIL-3.png`. Marked `done` on 2026-11-30 on your word that it's done; the file isn't in `.docs/evidence/` yet, so save it there before the review |
| MAIL-4 | Design and use a transactional email template for user welcome emails. | ✅ done | M8 | A designed welcome email is a Mailjet transactional template (id in `MAILJET_TEMPLATE_WELCOME`; repo copy and setup steps in `modules/email/mailjet-templates/welcome.html`, `.txt`, `README.md`). A registration queues `welcome` (`auth.service.js`), and the Mailjet transport sends it by `TemplateID` with `{ name }` as `Variables` (tested with Nock). Received 2026-11-30 through `npm run email:test` with `--name Ana`: `MAIL-4.png` |
| MAIL-5 | Set up your app to use Sendgrid/Mailjet SMTP relay. | ⬜ todo | M8 | Nodemailer transport, `EMAIL_TRANSPORT=smtp`, `SMTP_URL` to `in-v3.mailjet.com`. Evidence: `MAIL-5.png` |
| MAIL-6 | Create and use a dynamic email template with placeholders. | ✅ done | M8 | `cart-changed` is a Mailjet transactional template (`MAILJET_TEMPLATE_CART_CHANGED`) with `{{var:name}}`, a `{% for item in var:items %}` loop over `{{item.name}}` and `{{item.message}}`, and `{{var:cartUrl}}` (repo copy in `mailjet-templates/cart-changed.html`, `.txt`; `test/unit/mailjet-templates.test.js` checks it uses only the variables the app sends). `notifyDiscontinued` queues it per cart owner with `{ name, items, cartUrl }`. Received 2026-11-30 with the name and both sample items filled in: `MAIL-6.png` |
| MAIL-7 | Set up Sendgrid/Mailjet webhooks for email event notifications. | ⬜ todo | M8 | `POST /webhooks/mailjet` with Basic auth (Mailjet doesn't sign events), `email_events`, dedupe on message id, event and time, a tunnel for local work (`MAIL_DFA.md`) |
| MAIL-8 | Set up two-factor authentication for your SendGrid account. | ✅ done | M8 | On the Mailjet account (the card allows either provider). An account setting the code can't show. Turned on 2026-11-30 (marked `done` on your word). Evidence: `MAIL-8.png`, not in `.docs/evidence/` yet: save the security page with 2FA on, no backup codes or QR code visible |
| MAIL-9 | Authenticate your domain for better email deliverability. | ⬜ todo | M8 | SPF and DKIM TXT records for your domain in Mailjet, plus DMARC. Evidence: `MAIL-9.png` |

### 13.14 Front end (not a PDP card)

No card defines these, so the items come from section 10.

| ID | Item | Status | Stage | Notes |
|---|---|---|---|---|
| FE-1 | Monorepo and app scaffold | ✅ done | M0 | Root workspaces `fe` and `be`; shadcn and Tailwind initialized in `fe/` |
| FE-2 | Typed API client | 🟡 partial | F1 | Axios client with hand-written types (`fe/src/api/`). `be/openapi.json` now exists. Missing: `npm run api:types -w fe` (openapi-typescript) and applying the generated types to each call |
| FE-3 | Register, login, session | ✅ done | F1 | `httpOnly` cookie, silent refresh, per-field server errors (`applyServerErrors`), route guards. Account and admin users pages are built too |
| FE-4 | Catalog: filter, sort, pagination in the URL | ✅ done | F1 | `pages/catalog`: status and created-date filters, sort and pagination in the URL (`components/product-filters`), add to cart on each card (ITEMS_DFA) |
| FE-5 | Product page: live availability, add to cart | ✅ done | F1 | `/products/:id` (`pages/product`): picture gallery, live price and stock from `GET /products/:id/availability` (`staleTime: 0`), quantity and add to cart, description; cards link to it and "Back to products" keeps the list's filters. `GET /products/:id` and `/availability` in `catalog.routes.js`, tested in `catalog.test.js` (ITEMS_DFA, CART_DFA) |
| FE-6.1 | `AVAILABLE` line renders with stepper capped at available stock | 🟡 partial | F2 | Built in `components/cart/cart-line` with `QuantityStepper`; checked in the browser with the seeded carts. Missing: component tests (no fe test runner yet) |
| FE-6.2 | `INSUFFICIENT_STOCK` renders its message, reduce action, and blocks checkout | 🟡 partial | F2 | Built and checked in the browser. Missing: component tests |
| FE-6.3 | `HELD_BY_OTHERS` renders its message and blocks checkout | 🟡 partial | F2 | Built. Missing: component tests |
| FE-6.4 | `OUT_OF_STOCK` renders its message and blocks checkout | 🟡 partial | F2 | Built and checked in the browser. Missing: component tests |
| FE-6.5 | `DISCONTINUED` renders greyed, offers remove only, and blocks checkout | 🟡 partial | F2 | Built and checked in the browser. Missing: component tests |
| FE-6.6 | A line with `previousPriceCents` shows old and new price, with "Got it" | 🟡 partial | F2 | Built and checked in the browser. Missing: component tests |
| FE-7 | Checkout blockers and `409` handling: reasons shown per line | 🟡 partial | F2 | `components/cart/cart-summary` handles `CHECKOUT_BLOCKED`, `CART_CHANGED` and `CHECKOUT_IN_PROGRESS`; a price changed before the click was checked in the browser. Missing: component tests |
| FE-8 | Hold countdown, "Buy", expiry | ✅ done | F2 | `components/checkout/checkout-card` and the cart's in-progress banner, counting down from `expiresAt` and `serverNow`. Checkout, "Buy" and the order page checked in the browser |
| FE-9 | Staff product management: price, stock, discontinue, image upload | 🟡 partial | F3 | Items page `/staff/products`: table with the same filters, and a create modal with picture upload (ITEMS_DFA). Editing price and stock, and discontinuing, come with the next DFA |
| FE-10 | Two-customer race in the browser (Playwright, two contexts) | ⬜ todo | F3 | |
| FE-11 | Production container: multi-stage build, nginx with SPA fallback | ⬜ todo | F3 | |

### 13.15 Theory, answered in a separate file

Not built, so not tracked by status here. Listed so nothing is lost.

| Card | Part | Items |
|---|---|---|
| Cron Jobs (1) | "You should know" | 4 |
| Code coverage (11) | "You should know" | 7 |
| Authentication & Authorization (5) | Questions | 15. The project's auth (`AUTH_DFA.md`) gives each answer a concrete example |
| Database migrations (6) | Questions | 12 |
| SQL / SQL queries (7) | Questions | 10 |
| Redis for caching (8) | Questions | 9, answered in writing as well as built above |

Reading items inside practical cards (TEST-1, TEST-4.1, TEST-7.1 and the "understand" half of EXP-2) also get a written note there.

### 13.16 Conventions that make checks reliable

**Put the requirement ID in the test title.** A check can then find the exact test for a row, and one test can carry several IDs:

```js
it('[CART-11.1] gives the last unit to exactly one of two customers', async () => { /* ... */ });
```

| Suite | Run one requirement |
|---|---|
| Vitest (`be`) | `npm test -w be -- -t "CART-11.1"` |
| Vitest (`fe`) | `npm test -w fe -- -t "FE-6.1"` |
| Playwright (`fe`) | `npx playwright test --grep "FE-10"` from `fe/` |

**Name evidence after the requirement:** `.docs/evidence/MAIL-8.png` or `.docs/evidence/SEQ-17.md`. Never include an API key or other secret in a screenshot or note.

### 13.17 How to run a progress check

Whoever runs the check, person or Claude, follows these steps in order:

1. Start the stack with `docker compose up -d`: Postgres and Redis, which the tests both need (`my_store_test`, and Redis database 15). If it can't start, report that, and leave statuses that depend on running code unchanged, marked **not verified**. Without Redis most tests still pass on the Postgres fallback, but the cache and dashboard tests fail.
2. Run whatever exists of `npm run lint`, `npm run build`, `npm test`, `npm run coverage` (it must exit 0: that's the gate), `npm test -w fe` and `npx playwright test` in `fe/`. Run `npm run test:race` 10 times; a race test that passes only some of the time counts as `failing`. **Run the suites one after another, never at the same time:** `npm test` and `npm run test:race` share `my_store_test` and truncate its tables before each test, so overlapping runs fail each other with errors that look like real bugs (foreign key violations, `401` instead of `409`).
3. Read each row's card item against the code and set its status:

| Row kind | `done` only if | Otherwise |
|---|---|---|
| Built in the code | The code the note names exists and does what the card item says | Started or incomplete: `partial`. Missing: `todo` |
| Has a tagged test | As above, and the tagged test passes | Tagged test fails: `failing` |
| Names an evidence file | The file exists in `.docs/evidence/` and shows what the item asks | Never inferred from the code. No file: `todo` |
| Can't be checked from the code (reading items, work outside the repo) | Leave the status as it is | Keep or add a note saying why |

4. Watch for a false pass: **a Vitest `-t` (or Playwright `--grep`) filter that matches no test still exits 0**, reporting every test as skipped, so check that the tagged test actually ran (`Tests  1 passed`, not `32 skipped`).
5. Any row that was `done` and no longer works moves to `failing` and is reported as a regression.
6. Update the Status column and the summary counts, add a line to the check log, and report in this order:
   - **Regressions:** rows that were `done` and now fail
   - **Failing:** ID, and the reason
   - **Partial:** ID, and what's missing
   - **Left in the current milestone:** the earliest milestone with open rows, then the IDs
   - **Later milestones:** count of open rows per milestone
   - **Not verified:** anything that couldn't be checked, and why

### 13.18 Check log

| Date | Commit | ✅ Done | 🟡 Partial | ⬜ Todo | Notes |
|---|---|---|---|---|---|
| 2026-11-10 | e714ab7 | 2 | 1 | 151 | M0 code check, old tracker format (status needed a tagged test) |
| 2026-11-14 | 0387bc8 | 11 | 4 | 139 | Old tracker format. Auth stage A and the email outbox built; no test runner, so built items without tests stayed `todo` |
| 2026-11-14 | 0387bc8 | 29 | 17 | 97 | Tracker rebuilt around the original card wording, with status set by what the code implements rather than by tagged tests, so the counts aren't comparable with earlier rows. Lint shows only the two expected shadcn warnings, `npm run build` passes, and migrate, seed, undo all and migrate again succeed on an empty database. No `.docs/evidence/` yet. `/health` not probed (API not running) |
| 2026-11-14 | 0387bc8 + uncommitted | 31 | 16 | 96 | Swagger set up: SET-10 `done`. SEQ-5 corrected to `done` (account deletion destroys session rows). `/api/docs` renders with no console or CSP errors; `GET` works from Try it out, and unsafe methods answer `403 ORIGIN_NOT_ALLOWED` until the docs origin is in `CORS_ORIGINS` |
| 2026-11-15 | 0387bc8 + uncommitted | 60 | 30 | 53 | Cart (M5, F2) and items (ITEMS_DFA) built since the last line. Summary recounted from the rows, which had moved ahead of it. Lint shows only the two expected shadcn warnings, `npm run build` passes, `npm test` 112 passing, `npm run test:race` passed 10 runs in a row (15 tests each). Status changes in this check: SET-8 `done` (`npm test` exists), TEST-4.2 `partial` (hand-written stubs). No coverage, `fe` tests or Playwright yet, and no `.docs/evidence/` |
| 2026-11-20 | 0387bc8 + uncommitted | 61 | 30 | 52 | Since the last line: product page, created-date range filter, `sortingParameter`/`sortingValue` sorting. FE-5 `done`. Summary corrected (the Front end row was one behind its rows). No row regressed. Lint shows only the two expected shadcn warnings, `npm run build` passes (one chunk-size warning, 962 kB), `npm test` 118 passing, `npm run test:race` passed 10 runs in a row (15 tests each) when run alone. Two runs that overlapped with `npm test` failed, hence the new note in step 2. `/health` answered `ok`, `database: up`. Text brought in line with decisions made since: theme palette (7.1), copy files, shadcn list, `sharp`, no async wrapper, the `test:race` command (section 6), the directory tree, and a milestone state table in section 8. No `.docs/evidence/`, coverage, `fe` tests or Playwright yet |
| 2026-11-20 | 0387bc8 + uncommitted | 76 | 25 | 42 | Mocha replaced by Vitest 5, then M3 finished. Testing basics 11 done (TEST-4.2, 5, 6.2, 6.3, 8 newly `done`), Code coverage 10 done. `npm test` 224 passing in 15 files; `npm run coverage` passes its gate at 98.1 / 90.7 / 99.4 / 98.9 and fails it on the unit tests alone. First `.docs/evidence/` files: COV-3, 4, 5, 8, 9, 10. A stress run of the outbox tests found a real bug (new emails took the API's clock, the claim uses Postgres's), fixed in the `EmailOutbox` model with a regression test. Left on these cards: reading items TEST-1, 4.1, 7.1, and TEST-9 (Nock, M8) |
| 2026-11-22 | 509571c | 78 | 26 | 39 | Docker card checked against its screenshot (wording matches). DOCK-4 and DOCK-5 `done` on `my_store`'s own stack, DOCK-3 `partial` (own project, not cloned). `docker compose --profile api up -d` first crashed on a stale API image (`MODULE_NOT_FOUND`, dependencies added since it was built); `--build` fixed it, and all three containers came up healthy. Evidence: DOCK-4, DOCK-5. Left on the card: DOCK-2 (`hello-world`), the Git clone in DOCK-3, and DOCK-6's `fe` image and clean-clone demo |
| 2026-11-22 | 509571c + uncommitted | 84 | 24 | 35 | PostgreSQL basics checked against the app's own code: PG-1 to PG-4, PG-6 and PG-7 `done` (migrations, services, the race suite), PG-5 `partial` (the app uses `count` only; no feature needs `SUM`/`GROUP BY` yet). PostgreSQL basics 6 of 7. Separate `psql` practice scripts were written, then dropped as redundant, since the app is the evidence. Also added: `products.is_top` (migration with a data fix for "Ros test item", undo and redo checked), `isTop` on every product response, OpenAPI re-exported, ITEMS_DFA sections 4.5, 6 and 7, and a `TopBadge` on the product card, product page and staff table, checked in the browser at desktop and phone width. Lint shows only the two expected shadcn warnings, `npm run build` passes, `npm test` 225 passing |
| 2026-11-24 | 509571c + uncommitted | 91 | 23 | 29 | Cron Jobs built around `pick-top-item` (`CRON_DFA.md`): `worker.js`, the job registry, runner and scheduler (`cron` 4.4.0), `job_runs`, `products_one_top_idx`, `npm run job`, a compose `worker` service. CRON-1 to CRON-7 `done`; Cron Jobs 7 of 7. The DST tests found that `cron` 4.4.0 runs a 04:xx Kyiv job twice on the autumn change day, so `auth-cleanup` moves to 05:30; a test of three picks at once found that locking the current top row doesn't serialize picks when there is none, fixed with an advisory lock. Checked by hand: `npm run job -- pick-top-item` and the worker on a 3-second schedule, stopped with SIGTERM. Lint shows only the two expected shadcn warnings, `npm test` 257 passing, coverage 98.2 / 91.1 / 99.5 / 99.0 (`src/worker.js` excluded like `server.js`) |
| 2026-11-28 | 98a108e | 91 | 23 | 29 | Progress check with no code changes since the last line (`98a108e` commits the 2026-11-24 work). No status changed and no row regressed; summary counts recounted from the rows and match. Lint shows only the two expected shadcn warnings, `npm run build` passes (chunk-size warning only), `npm test` 257 passing in 18 files, `npm run coverage` exits 0 at 98.2 / 91.1 / 99.5 / 99.0, `npm run test:race` passed 10 runs in a row (15 tests each). Still open in M7: `release-expired-reservations` and `flush-email-outbox` (the API still starts `startSweeper` and `startOutboxPoller` in `server.js`) and `auth-cleanup`. Not verified: `/health` (API not running), and `fe` tests and Playwright (none exist yet) |
| 2026-11-28 | 98a108e + uncommitted | 101 | 23 | 19 | M6 built (`REDIS_DFA.md`): the Redis catalog cache on `GET /products` and `GET /products/:id` (cache-aside, generation key incremented after commit, stock merged in from Postgres on every hit, one-round-trip Lua read, fail-fast fallback to Postgres), `/health` `cache`, `X-Cache`, and the EJS staff dashboard. Redis for caching 8 of 9 (REDIS-9 waits for its screenshot), EXP-9 and PG-5 `done`. Measured before any code and after, with `npm run bench -w be` on demo data and on 20,000 bench products: list p50 4.3 to 25.8 ms → about 3.8 ms for every page, deep pages under load 106 → 1,028 req/s; REDIS-2, 3, 4, 7 evidence written. The first after-run found two Redis round trips costing about 0.8 ms each through Docker Desktop, so the read became one Lua call. A factory insert in `catalog.test.js` needed `invalidateCatalog()`, as the DFA predicted for SQL by hand. Lint shows only the two expected shadcn warnings, `npm run build` passes, `npm run coverage` exits 0 at 98.3 / 91.3 / 99.1 / 99.1 with 292 tests in 20 files, `npm run test:race` passed 10 runs in a row (15 tests each). Not verified: the dashboard in a browser (no staff session in the pane; its HTML is asserted in `dashboard.test.js`), `fe` tests and Playwright (none yet) |
| 2026-11-28 | 98a108e + uncommitted | 101 | 23 | 19 | Re-check after a latency breakdown of a cache hit. No code changed since the line above, so the suites weren't re-run; the summary was recounted from the rows and matches, and no status changed. `REDIS-3.md` gained "Where a hit's time goes": a hit is 3.4 ms on demo data, of which 0.93 ms is the Redis read, 1.19 ms the live-stock query and 0.36 ms HTTP and Express, while the old uncached read was 2.2 ms. Both paths make two round trips at 0.75 to 0.9 ms each through Docker Desktop, which is why Redis speeds up only queries with real work (price sort, deep pages, load). Step 1 of 13.17 now says the tests need Redis too. Still open on M6: `REDIS-9.png` |
| 2026-11-28 | f35717f | 101 | 23 | 19 | Progress check on the Redis commit (`f35717f`, clean tree). No status changed and no row regressed; the summary recounted from the rows matches. Lint shows only the two expected shadcn warnings, `npm run build` passes (chunk-size warning only), `npm run coverage` exits 0 at 98.3 / 91.3 / 99.1 / 99.1 with 292 tests in 20 files, `npm run test:race` passed 10 runs in a row (15 tests each). Each new tag runs real tests (`-t`: REDIS-1 8, REDIS-5 10, REDIS-6 6, REDIS-8 7, REDIS-9 2, EXP-9 6, PG-5 4). The live API, first time probed in a check: `/health` answered `ok`, `database: up`, `cache: up`; `GET /products` answered `MISS`, then `HIT`; `/staff/dashboard` signed out answered `401` with the sign-in page; Swagger UI `200`. Also: the 2026-11-28 lines above were put back in time order. Still open on M6: `REDIS-9.png`. Not verified: the dashboard signed in as staff, in a browser; `fe` tests and Playwright (none yet) |
| 2026-11-28 | f35717f + uncommitted | 103 | 24 | 16 | M8 started with Mailjet (`MAIL_DFA.md`, approved): the card allows either provider, and Mailjet's free plan is permanent where SendGrid's is a 60-day trial. Built: `transports/mailjet.transport.js` (`node-mailjet`, Send API v3.1), the start-up checks, `npm run email:test`, and Nock tests. MAIL-2 and TEST-9 `done`; MAIL-1 (account and key exist, screenshot missing) and MAIL-3 (command built, real send missing) `partial`. Building it found that Mailjet's numeric `MessageID`s lose precision in `JSON.parse`, so the outbox stores `MessageUUID`. `test/setup.js` now overrides the Mailjet settings from `.env`, so no test can use the real account. Guide, AUTH_DFA, C4 files, CLAUDE.md, `.env.example` and compose say Mailjet now. Lint shows only the two expected shadcn warnings, `npm run coverage` exits 0 at 98.4 / 91.6 / 99.1 / 99.1 with 313 tests in 21 files. Not re-run: the race suite (nothing on its path changed) |
| 2026-11-28 | f35717f + uncommitted | 104 | 23 | 16 | MAIL-3 `done`: `npm run email:test` sent the welcome email through Mailjet for real (outbox row 48, `sent`, first attempt, Mailjet message id stored) and it arrived, in Gmail's spam folder. Evidence: `MAIL-3.png`. The spam placement is DMARC: the sender is a `gmail.com` address, sent from Mailjet's servers, so SPF and DKIM can't align with `gmail.com`; MAIL-9 with your own domain fixes it. No code changed since the line above |
| 2026-11-28 | f35717f + uncommitted | 104 | 23 | 16 | MAIL_DFA step 5: the welcome and cart-changed Mailjet templates written in Mailjet's template language (HTML and text, `be/src/modules/email/mailjet-templates/`) with the steps to create and publish them, a unit test that they use only the variables the app sends, and `TemplateErrorReporting` on template sends. No status changed: MAIL-4 and MAIL-6 wait for the templates in Mailjet and their screenshots. Lint shows only the two expected shadcn warnings, `npm run coverage` exits 0 with 316 tests in 22 files |
| 2026-11-30 | f35717f + uncommitted | 106 | 21 | 16 | MAIL-4 and MAIL-6 `done`: both templates created and published in Mailjet as transactional templates (ids in `.env`), sent with `EMAIL_TRANSPORT=mailjet npm run email:test`, and received with the name and the `{% for %}` item list filled in (`MAIL-4.png`, `MAIL-6.png`). Sendgrid/Mailjet goes to 4 done, 1 partial, 4 todo (44%); the PDP cards to 101 of 127 (80%). No code changed except the README's Mailjet steps |
| 2026-11-30 | f35717f + uncommitted | 107 | 20 | 16 | MAIL-1 `done` without a screenshot of the key page: `.env` is git-ignored and holds the secret, so it can't be shown, and the emails sent through the Send API (`MAIL-3.png`, `MAIL-4.png`, `MAIL-6.png`) already prove a valid key. Sendgrid/Mailjet goes to 5 done, 4 todo (56%); the PDP cards to 102 of 127 (80%). No code changed |
| 2026-11-30 | f35717f + uncommitted | 107 | 20 | 16 | The app's own emails switched to Mailjet (`EMAIL_TRANSPORT=mailjet` in `.env`). The outbox now refuses reserved domains (`reservedEmailDomain()`, the seeded `@my-store.local` accounts and test addresses) before the request when the transport declares `deliversToInboxes`, so seeds can't bounce; checked on the running API (a reset for the seeded admin is row `failed` with "Not sent: … reserved domain", no request). Also since the last line: Compose publishes ports on `127.0.0.1` only, and the logger redacts `.env` secrets, Authorization headers, JWTs and URL passwords (`test/unit/logger.test.js`). No status changed |
| 2026-11-30 | f35717f + uncommitted | 107 | 20 | 16 | The first email from the app's own flows through Mailjet received: verify-email, rendered by the app and sent as `HTMLPart`/`TextPart` (outbox row 53 `sent`, provider `mailjet`). Saved as `MAIL-2.png`, MAIL-2's evidence. No status changed |
| 2026-11-30 | 5c3d710 | 106 | 21 | 16 | Progress check on the Mailjet commit (`5c3d710`, clean tree). **Regression:** MAIL-3 `done` → `partial`, because `.docs/evidence/MAIL-3.png` doesn't exist and was never committed (the 2026-11-28 line says it was saved); the command and the real send stand, only the evidence is missing. MAIL-1's note now cites `MAIL-2.png` instead. Sendgrid/Mailjet 4 done, 1 partial, 4 todo (44%); the PDP cards 101 of 127 (80%). Summary recounted from the rows and matches. Lint shows only the two expected shadcn warnings, `npm run build` passes (chunk-size warning only), `npm test` 324 passing in 23 files, `npm run coverage` exits 0 at 98.4 / 91.7 / 99.1 / 99.1, `npm run test:race` passed 10 runs in a row (15 tests each), live `/health` answered `ok`, `database: up`, `cache: up`. Left in M0: DOCK-2, DOCK-3. Not verified: `fe` tests and Playwright (none yet), and account-side items (MAIL-8, MAIL-9) |
| 2026-11-30 | 5c3d710 + uncommitted | 108 | 20 | 15 | MAIL-3 and MAIL-8 `done` on your word: MAIL-3's test email was received, and 2FA is on for the Mailjet account. Neither `MAIL-3.png` nor `MAIL-8.png` is in `.docs/evidence/` yet, so both are marked done ahead of their evidence; save them before the review. Sendgrid/Mailjet 6 done, 3 todo (67%); the PDP cards 103 of 127 (81%). No code changed |

---

*SendGrid terms: [Twilio SendGrid changelog](https://static1.twilio.com/en-us/changelog/sendgrid-free-plan), [2026 pricing summary](https://automationatlas.io/answers/sendgrid-pricing-explained-2026/). DFA structure: [COAX DFA template](https://coaxsoft.github.io/coax_dfa).*
