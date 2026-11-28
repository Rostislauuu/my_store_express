# DFA: Redis cache for the public catalog

**Feature:** the public Products list and product page are served from Redis when they can be, so a customer browsing the store waits less and Postgres does less work. Stock is never taken from the cache, and nothing on the cart or checkout path uses Redis
**Template:** [COAX DFA](https://coaxsoft.github.io/coax_dfa)
**Status:** built 2026-11-28. Tests: `test/integration/catalog-cache.test.js`, `test/integration/dashboard.test.js`. Measured: `.docs/evidence/REDIS-2.md`, `REDIS-3.md`, `REDIS-4.md`, `REDIS-7.md`
**Guide references:** section 3 (`ioredis`), section 7.6 (freshness), section 8.2 (the Redis rule), section 10.7 (REDIS-1 to REDIS-9), EXP-9 and PG-5 (the staff dashboard)
**Depends on:** `ITEMS_DFA.md` (the list and product page, "descriptive part from Redis, `available` from Postgres", 3.4), `CART_DFA.md` (availability is never cached), `CRON_DFA.md` (`pick-top-item` changes `isTop`, and its invalidation was left to this DFA)

**Scope.** A Redis connection that fails fast, a cache-aside helper, caching `GET /products` and `GET /products/:id`, invalidating after the writes that change them, `X-Cache` and `/health` reporting, hit and miss statistics, an EJS staff dashboard that shows them, and the measurements the card asks for. **Not here:** rate-limit counters in Redis (Decisions at a glance), job locks (CRON_DFA keeps Postgres advisory locks), sessions, and any cart, checkout, availability or staff data.

---

## Baseline, before Redis (measured 2026-11-28, `98a108e`)

`npm run bench -w be` against `npm run dev:be` on the host, Postgres 17 in Docker. One client sends requests one after another (the time one customer waits), then autocannon sends 50 at a time for 10 seconds.

| Scenario | Demo data (27 active), p50 | 20,000 bench products, p50 | 20k, 50 connections |
|---|---|---|---|
| List, page 1 | 3.4 ms | 4.8 ms | |
| List, pages 1 to 50, newest first | 2.8 ms | 4.3 ms | 552 req/s, p50 86 ms |
| List, pages 1 to 50, by price | 2.7 ms | 16.7 ms | |
| List, the last 50 pages (deep `OFFSET`) | 2.6 ms | 25.8 ms | 106 req/s, p50 443 ms |
| Product page | 2.1 ms | 1.8 ms | 1,357 req/s, p50 31 ms |

What it says: with 27 products every request is fast already. With 20,000, the list's cost is the `count(*)` over the filter, the sort without a matching index (price), and `OFFSET`, which reads and throws away every row before the page. Under load those queries queue for the pool, so a deep page waits close to half a second. The product page is one indexed lookup and gains little from any cache.

## After Redis (measured 2026-11-28, same data, cache warm)

| Scenario | 20k before, p50 | 20k after (HIT), p50 | 20k under load, before → after |
|---|---|---|---|
| List, page 1 | 4.8 ms | 3.6 ms | |
| List, pages 1 to 50, newest first | 4.3 ms | 3.8 ms | 552 → 1,013 req/s, p50 86 → 47 ms |
| List, pages 1 to 50, by price | 16.7 ms | 3.9 ms | |
| List, the last 50 pages | 25.8 ms | 3.8 ms | 106 → 1,028 req/s, p50 443 → 47 ms |
| Product page | 1.8 ms | 2.75 ms | 1,357 → 1,988 req/s |

Every cached list request now takes about 3.8 ms, whatever the sort or the page. A miss costs 1.3 to 2 ms more than no cache. On the 27-product demo data a single request is about 1 ms slower (4 against 3 ms), and throughput under load is still 55% higher. Details, and why the product page got slower for one customer: `.docs/evidence/REDIS-3.md`.

---

## Decisions at a glance

| Topic | Decision | Rejected alternative, and why |
|---|---|---|
| What's cached | The public list (`GET /products`) and the product page (`GET /products/:id`), as the JSON they answer, **minus `available`** | The staff list: staff need `onHand`, `reserved` and `imageCount` exact. Availability, the cart, checkout: a cached stock count must never decide who gets the last unit (guide 8.2) |
| Stock on a cached response | `available` is read from Postgres on every request, for the ids in the response, in one query by primary key, and merged in (ITEMS_DFA 3.4) | Caching it with a short TTL: a sold-out item would look buyable. Invalidating on every stock change: every checkout, purchase and sweep would clear the catalog |
| Pattern | Cache-aside: read Redis; on a miss read Postgres, answer, and store the result with a TTL | Write-through: every write path would need to build list pages. Read-through in a proxy: a new service for two routes |
| Keys | `catalog:<generation>:list:<normalized query>` and `catalog:<generation>:product:<id>`, readable so `redis-cli` shows what's cached. The generation is the number in `catalog:gen` | Hashed keys: shorter, but a demo can't tell which page a key is |
| Invalidation | Every catalog write increments `catalog:gen` after its transaction commits (`transaction.afterCommit`, awaited, so the response to staff comes after the cache is cleared). Old keys are never read again and expire on their TTL | Deleting keys: list keys can't be enumerated without `SCAN`, and the cache-aside race below stays open |
| The cache-aside race | Closed by the generation: a reader that loaded old rows before a commit stores them under the old generation, which no later request reads | Delete-on-write: that reader stores the old rows after the delete, and they're served until the TTL |
| TTL | 60 seconds (`CACHE_TTL_SECONDS`), the backstop for a missed invalidation. Matches `fe`'s catalog `staleTime` | No TTL: a missed invalidation would be stale forever. Seconds: almost every request would be a miss |
| Writes that invalidate | `createProduct` (staff), `pickTopItem` (the worker, so the worker connects to Redis too). The items editing DFA adds its writes the same way | Invalidating on stock changes: stock isn't cached |
| Seeders and SQL by hand | Not invalidated; the TTL covers them, and `npm run cache:clear -w be` increments the generation at once | Hooks on every model write: raw SQL and seeders skip them anyway |
| Redis unavailable | Every Redis call fails within `REDIS_COMMAND_TIMEOUT_MS` (200 ms) or at once when disconnected (no offline queue), and the request is answered from Postgres with `X-Cache: BYPASS`. The outage is logged once, and so is the recovery. `/health` says `cache: down` and still answers `200` | Queueing commands until Redis is back: requests would hang. Failing the request: the cache would be a new way for the store to go down |
| After a reconnect | Each process increments the generation when its connection comes back, because an invalidation it sent while disconnected was lost | Trusting the TTL alone: up to 60 seconds of a page staff just changed |
| A lost generation key | If `catalog:gen` is missing (evicted, or a fresh Redis), it's set to the current time in milliseconds with `SET NX`, so a new generation never repeats one still in use | Starting again at 0: keys from an old generation 0 could be read again |
| Reading an entry | One round trip: a read-only Lua script (`#!lua flags=no-writes`) returns the generation and the entry together. A missing generation is then created with `SET NX` | Two `GET`s (generation, then entry): measured at about 0.8 ms per round trip on Docker Desktop, which was most of a hit's cost (REDIS-3). A script that also writes: Redis refuses it when a `noeviction` Redis is full, so every read would fail |
| Stampede | Concurrent misses for one key in one process share one Postgres load (an in-process map of promises) | Locks in Redis: more round trips, and the stampede across processes is small at this size (noted in REDIS-8) |
| Memory | Redis runs as a pure cache: `maxmemory 64mb`, `allkeys-lru`, no RDB or AOF | `noeviction`: when full, every write fails, including the generation increment, so invalidation stops (measured in REDIS-7). Persistence: a restart losing the cache is harmless |
| Statistics | Hits and misses per namespace in a Redis hash (`cache:stats`, shared by every process), Redis's own `INFO`, and per-process fallback counts. Shown on the staff dashboard | Counters in process memory only: wrong as soon as there are two processes |
| Rate limits | Stay in process memory. AUTH_DFA planned moving them to Redis in M6 | With `allkeys-lru`, Redis may evict a limiter's counter, which resets someone's login attempts; doing it properly needs a second Redis with `noeviction`. One API process doesn't need shared limits yet (question 1) |
| Where it's shown | An EJS page at `/staff/dashboard`, served by `be`, staff only: cache, Redis, job runs, stock reports | A JSON endpoint and a page in `fe`: EXP-9 asks for a template engine |

---

## 1. Feature Description

### 1.1 Why?

Every visit to the Products page runs two queries: the page with each cover picture joined in, and a count of everything that matches the filter. Both get slower as the catalog grows, and both run again for every customer who opens the same page, although the descriptive data changes only when staff create an item or the daily top item moves. The card also asks to see what a cache does: hit and miss, eviction, running out of memory, consistency with the database, and what happens when Redis goes away.

### 1.2 Goal

- A repeated list or product page request reads Redis plus one primary-key query, instead of the full queries.
- A customer never sees a stock figure from the cache, and never sees a product list older than the last staff change once that change's response has arrived.
- Stopping Redis changes nothing for customers except speed.
- Hit rate, memory and evictions are visible to staff.

### 1.3 What a cached entry holds

| Key | Value | On a hit, from Postgres |
|---|---|---|
| `catalog:<gen>:list:status=active\|from=\|to=\|sort=createdAt:DESC\|page=1\|size=20` | `{ items, total }`: the public product JSON (ITEMS_DFA 7) without `available` | `SELECT id, on_hand - reserved AS available FROM products WHERE id IN (…)` for the page's ids |
| `catalog:<gen>:product:<id>` | `{ product }` without `available` | The same query, for one id |
| `catalog:gen` | The current generation | |
| `cache:stats` | A hash: `catalog:list:hit`, `catalog:list:miss`, `catalog:product:hit`, `catalog:product:miss` | |

A `404` is never cached. Created dates in the key are the normalized ISO instants, so two spellings of one instant share a key.

### 1.4 Challenges / Risks

| Risk | Handling |
|---|---|
| A stale page after a staff change | The generation increment is awaited after commit, before the response. The TTL bounds anything missed |
| An increment that fails (Redis down, or `noeviction` full) | Logged. Each process increments again when its connection returns. Otherwise the TTL bounds it to 60 seconds |
| Redis slower than Postgres | The 200 ms timeout. A slow Redis costs at most that, then the request reads Postgres |
| Key-space pollution: many distinct `createdFrom` values each create a key | Bounded by `maxmemory`, LRU and the TTL. Cached entries are small (a page of 20 is about 8 kB) |
| Cache penetration: requests for ids that don't exist always reach Postgres | Accepted: a `404` is one indexed lookup. Noted in REDIS-8 |
| Round trips cost more than expected | Measured at 0.7 to 0.8 ms each through Docker Desktop (REDIS-2). The read is one Lua call, and storing an entry and counting hits aren't awaited |
| Tests leaking cache between tests | Tests use Redis database 15, flushed with the tables before each test; the dev cache is database 0 |

---

## 2. Non-Functional Requirements

| Attribute | Requirement |
|---|---|
| **Reliability** | Redis is optional. Every Redis failure falls back to Postgres within 200 ms. Postgres stays the source of truth, and stock is always read from it |
| **Performance** | A list hit is two Redis `GET`s and one primary-key query. Target: at least twice the throughput of the baseline on the 20k data set under load, and deep pages no slower than page 1 (`.docs/evidence/REDIS-3.md`) |
| **Security** | Redis listens only inside compose and on localhost. Only public data is cached, so a leaked cache shows nothing the API doesn't already show to anyone. The dashboard needs a staff session |
| **Scalability** | Any number of API replicas share one cache and one generation. Invalidation is one `INCR`, whatever the number of keys |
| **Observability** | `X-Cache: HIT \| MISS \| BYPASS` on both routes, `cache` in `/health`, statistics and `INFO` on the dashboard, one log line per outage and per recovery |
| **Maintainability** | One helper (`shared/cache`) does the Redis work; a module adds a namespace and calls `read()` and `invalidate()` |

**Not affected:** the cart, checkout, reservations, availability, auth and the staff list. `fe` changes nothing: its catalog `staleTime` is already 60 seconds.

---

## 3. Sequence Diagrams

### 3.1 A list request: hit and miss

```mermaid
sequenceDiagram
    autonumber
    participant FE as fe
    participant API as be /api/v1/products
    participant R as Redis
    participant DB as PostgreSQL

    FE->>API: GET /products?page=2
    API->>R: EVALSHA cacheRead catalog:gen "catalog:" ":list:…page=2|size=20"
    Note over R: GET catalog:gen → 1795856882015, then GET catalog:1795856882015:list:…
    alt hit
        R-->>API: {items, total} (no available)
        API->>DB: SELECT id, on_hand - reserved FROM products WHERE id IN (…20 ids)
        API-->>FE: 200, X-Cache: HIT
    else miss
        R-->>API: nil
        API->>DB: page with covers, and count(*)
        API-->>FE: 200, X-Cache: MISS
        API-)R: SET key {items, total} EX 60 (not awaited)
    end
    API-)R: HINCRBY cache:stats catalog:list:hit|miss 1
```

### 3.2 Invalidation, and the race it closes

```mermaid
sequenceDiagram
    autonumber
    actor S as Staff
    participant A as be (customer request)
    participant B as be (staff request)
    participant R as Redis
    participant DB as PostgreSQL

    A->>R: cacheRead → generation 7, no entry
    A->>DB: list query (reads the old rows)
    S->>B: POST /staff/products
    B->>DB: INSERT … COMMIT
    B->>R: INCR catalog:gen → 8 (afterCommit, awaited)
    B-->>S: 201
    A->>R: SET catalog:7:list:… (old rows, under generation 7)
    Note over R: Every request from now reads generation 8, so the old rows are never served
```

### 3.3 Redis down

```mermaid
sequenceDiagram
    autonumber
    participant FE as fe
    participant API as be
    participant R as Redis (stopped)
    participant DB as PostgreSQL

    FE->>API: GET /products
    API->>API: connection not ready, no offline queue
    API->>DB: page and count
    API-->>FE: 200, X-Cache: BYPASS
    Note over API: "Redis unavailable" logged once
    R-->>API: reconnected (backoff up to 5 s)
    API->>R: INCR catalog:gen (an invalidation may have been lost)
    Note over API: "Redis reachable" logged once
```

---

## 4. Actions

### 4.1 `be`: shared code

| File | Content |
|---|---|
| `src/shared/redis/redis-client.js` | `getRedis()`: one `ioredis` client per process, created on first use, connecting at once. `enableOfflineQueue: false`, `maxRetriesPerRequest: 1`, `commandTimeout`, reconnect with backoff (200 ms steps, at most 5 s). Logs "unavailable" once per outage and "reachable" once per recovery. `onReconnect(fn)` for work after a reconnect. `isRedisReady()`, `whenRedisReady(ms)`, `pingRedis()`, `closeRedis()` |
| `src/shared/cache/cache.js` | `defineNamespace(name, { ttlSeconds })` → `{ read(kind, key, load, { project }), invalidate() }`. `read` returns `{ value, cache }` with `cache` one of `HIT`, `MISS`, `BYPASS`, reads the generation and the entry in one Lua call, and stores `project(value)` (what may be cached) without awaiting it; `load` runs once per key per process at a time. `invalidate` waits up to 1 s for a connection (scripts and a just-started worker), then `SET NX` and `INCR` in one `MULTI`. Every namespace invalidates itself after a reconnect. `getCacheStats()` for the dashboard: the stats hash, `INFO`, `DBSIZE`, and this process's bypass and failure counts |

### 4.2 `be`: the catalog

| File | Change |
|---|---|
| `modules/catalog/catalog.cache.js` | The `catalog` namespace and `invalidateCatalog()` (also exported from the module for `cache:clear`) |
| `modules/catalog/catalog.public.js` | `listPublicCached(query)` and `getPublicCached(id)`: the public JSON through the cache, stored without `available`, with `available` merged in from one primary-key query on a hit. A separate file so the service can import the cache without a cycle |
| `catalog.controller.js` | `listPublic` and `getPublic` use them and set `X-Cache`. The staff list is unchanged |
| `catalog.service.js` | `getLiveStock(ids)`. `createProduct` and `pickTopItem` call `transaction.afterCommit(invalidateCatalog)` |
| `catalog.routes.js` | `X-Cache` documented on both routes |

### 4.3 `be`: health, entry points, dashboard

| File | Change |
|---|---|
| `modules/health/health.routes.js` | `cache: up \| down \| disabled`. A down cache never makes `/health` answer `503` |
| `server.js`, `worker.js`, `scripts/run-job.js` | Connect at start, close on shutdown |
| `modules/dashboard/` (routes, controller, service) | `GET /staff/dashboard` (`requireAuth`, `requireRole("staff")`), rendered with EJS from `be/views/dashboard.ejs` (and `dashboard-denied.ejs`, `partials/head.ejs`; inline styles in fe's palette, no scripts, so Helmet's CSP stays as it is). Sections: cache (hit rate per namespace, fallbacks), Redis (`used_memory`, `maxmemory`, policy, `evicted_keys`, `expired_keys`, `keyspace_hits` and `misses`, keys), job runs (the last 20, and per job: runs, failures, average and longest duration over 7 days), stock (low stock, units held per product, revenue from confirmed reservations, discontinued items still in carts). Refreshes every 15 seconds. A missing or expired session renders a page with a link to sign in, not JSON |
| `app/create-app.js` | `view engine` `ejs`, and the dashboard router after the health router |

### 4.4 Configuration

| Variable | Default | Meaning |
|---|---|---|
| `REDIS_URL` | `redis://localhost:6379` (compose: `redis://redis:6379`) | The cache's Redis. Tests use `/15` |
| `CACHE_ENABLED` | `true` | `false` skips Redis entirely (`X-Cache: BYPASS`); used for the comparison runs |
| `CACHE_TTL_SECONDS` | `60` | TTL of every catalog entry |
| `REDIS_COMMAND_TIMEOUT_MS` | `200` | How long a Redis command may take before the request reads Postgres |

Compose: `redis-server --maxmemory 64mb --maxmemory-policy allkeys-lru --save "" --appendonly no`, and the worker depends on Redis.

### 4.5 Scripts

| Command | Purpose |
|---|---|
| `npm run cache:clear -w be` | Increments the generation (after seeding or SQL by hand) |
| `npm run bench:seed -w be -- [count]`, `-- --remove` | The fixed benchmark data set (20,000 products with covers by default) |
| `npm run bench -w be -- --label <name> [--cold]` | Latency and load for the catalog (section 9). `--cold` increments the generation before each request, so every request is a miss |
| `npm run bench:redis -w be` | REDIS-2: the same data from Redis and from Postgres, 1,000 times each |
| `npm run redis:demo -w be -- eviction \| oom` | REDIS-4 and REDIS-7: shrinks `maxmemory` for a minute, fills it, reports, restores the settings |

### 4.6 `fe`

No change. `X-Cache` isn't read by the client.

---

## 5. C4 Diagrams

`cart-c4-container.puml` already has Redis as a container. It changes to: `be → redis: catalog cache (read, invalidate)`, `worker → redis: catalog invalidation`, and the note "never on the cart or checkout path" stays. Rate limits are removed from Redis's description.

---

## 6. Database Structure

**None.** No table, column or index changes. Redis holds only the keys in 1.3. The dashboard's reports read existing tables (`products`, `reservations`, `reservation_items`, `cart_items`, `job_runs`).

---

## 7. API Documentation

| Route | Change |
|---|---|
| `GET /products`, `GET /products/:id` | New response header `X-Cache: HIT \| MISS \| BYPASS`. Bodies unchanged, `Cache-Control: no-store` unchanged |
| `GET /health` | New field `cache`: `up`, `down` or `disabled`. `200` whenever Postgres is up |
| `GET /staff/dashboard` | New, HTML, outside `/api/v1`, staff only. Not in OpenAPI (it isn't part of the JSON contract) |

---

## 8. Test Coverage Requirements

Baseline: 98.2 / 91.1 / 99.5 / 99.0, from the 2026-11-24 check. The gate (85 / 80) must still pass. The whole suite runs with the cache on against Redis database 15, so every existing catalog test also checks that writes invalidate.

| Area | Cases | Tags |
|---|---|---|
| Hit and miss | The second identical list request is a `HIT` and sends one SQL query instead of two. The same for the product page. Different filters are different keys | `[REDIS-1]` `[REDIS-5]` |
| Stock is live | A cached list and product page show the new `available` straight after a checkout, without a miss | `[REDIS-6]` `[CART-6]` |
| Invalidation | After `POST /staff/products` the next list is a `MISS` and contains the item. After `pick-top-item`, `isTop` moves on the cached page. A rolled-back create changes no generation. Entries carry a TTL of at most `CACHE_TTL_SECONDS` | `[REDIS-6]` |
| The race | A load that started before a create commits stores its rows under the old generation; the next request misses and sees the item | `[REDIS-6]` |
| Stampede | 20 concurrent misses for one key run one load | `[REDIS-8]` |
| Redis down | With the connection closed: lists and product pages answer `200` from Postgres with `BYPASS`, `/health` says `cache: down` with `200`, a create still answers `201`. A Redis command error behaves the same. The outage is logged once | `[REDIS-8]` |
| Generation | A missing `catalog:gen` is created from the clock with `NX`; a reconnect increments it | `[REDIS-6]` |
| Disabled | `CACHE_ENABLED=false`: no Redis call, `BYPASS`, `cache: disabled` | `[REDIS-8]` |
| Dashboard | Staff get the page with every section; a customer gets `403`, no session gets the sign-in page. The aggregates match rows built by factories | `[EXP-9]` `[PG-5]` `[REDIS-9]` |

---

## 9. Measurements (evidence)

| ID | How | Evidence |
|---|---|---|
| REDIS-2 | `npm run bench:redis`: one page's JSON from Redis against the same page from Postgres, 1,000 times each, p50 and p99 | `REDIS-2.md` |
| REDIS-3 | `npm run bench` on the 20k set: the baseline above, then with the cache warm, then with `--cold` (every request a miss) | `REDIS-3.md` |
| REDIS-4 | `npm run redis:demo -- eviction`: `maxmemory` just above use, 2,000 entries written, `evicted_keys` rising, the catalog still answering | `REDIS-4.md` |
| REDIS-7 | `npm run redis:demo -- oom` with `noeviction`: writes refused with `OOM`, reads and the API still working, and the invalidation increment refused too | `REDIS-7.md` |
| REDIS-9 | The dashboard under load | `REDIS-9.png` |

---

## Decisions that change other documents

| Document said | This DFA | Why |
|---|---|---|
| Guide 10.7 (REDIS-1): `lib/cache` | `shared/cache` and `modules/catalog/catalog.cache.js` | The repo's layout (CLAUDE.md) |
| Guide 10.7 (REDIS-4): small `maxmemory` | 64 MB in compose; the demo shrinks it for a minute and restores it | A permanently tiny cache would make every other measurement about eviction |
| AUTH_DFA 4.6 and `middleware/rate-limit.js`: rate-limit stores move to Redis in M6 | They stay in memory until there's more than one API process, and then need a non-evicting Redis | Eviction would reset limits (Decisions at a glance) |
| `cart-c4-container.puml`: Redis holds rate limits | Catalog cache only; the worker invalidates | As above, and `pick-top-item` |
| CRON_DFA: the top-item invalidation left to M6 | `pickTopItem` increments the generation after commit | Built here |
| CLAUDE.md: tests need Postgres | Tests also use Redis database 15 (`docker compose up -d` starts both) | The suite runs with the cache on |

---

## Out of scope

Rate limits and sessions in Redis. Caching the staff list, availability, the cart or reservations. HTTP caching (`Cache-Control: public`, ETags): `fe`'s `staleTime` is the client cache, and a browser cache would answer the refetch after "Create item" with the old list (ITEMS_DFA). Redis Cluster or Sentinel (the read script builds a key at run time, which a cluster would need hash tags for). Warming the cache on start.

---

## Questions for the reviewer

1. **Rate limits.** Keep them in memory until there's a second API replica? Default: yes. Moving them needs a separate `noeviction` Redis (or `volatile-lru` with every cache key given a TTL and the limiter keys too), and `rate-limit-redis`.
2. **TTL.** 60 seconds, the same as `fe`'s `staleTime`. Longer gives a higher hit rate, at the cost of a longer worst case after a missed invalidation.
