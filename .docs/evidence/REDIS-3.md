# REDIS-3: how much faster the catalog answers with Redis

**Card item:** how does using Redis for caching improve the performance of an application?

Measured on 2026-11-28 with `npm run bench -w be` (`be/scripts/bench-catalog.js`) against `npm run dev:be` on the host (Node 22.14, macOS), with Postgres 17 and Redis 7 in Docker Desktop. The "before" runs are commit `98a108e`, before any Redis code. The "after" runs are the same commit plus the cache (REDIS_DFA), with the read done in one round trip.

**Method.**
- **Latency:** one client, requests one after another, which is how long one customer waits. Each scenario first sends one full rotation unmeasured (the warm-up, which also fills the cache), then 300 measured requests.
- **Load:** autocannon with 50 connections for 10 seconds.
- **Data sets:** the seeded demo catalog (27 active products), and a fixed bench set of 20,000 products with covers (`npm run bench:seed -w be`, values derived from the row number, so both sides read identical rows; removed afterwards).
- **Cold:** `--cold` increments the cache generation before each request, so every request is a miss. This is the cost of the miss path.

## Single customer, p50 (ms)

| Scenario | Demo, before | Demo, after (HIT) | 20k, before | 20k, after (HIT) | 20k, after (MISS) |
|---|---|---|---|---|---|
| List, page 1 | 3.44 | 4.23 | 4.83 | **3.58** | 6.13 |
| List, pages 1 to 50, newest first | 2.79 | 4.10 | 4.25 | **3.77** | 6.19 |
| List, pages 1 to 50, by price | 2.68 | 4.35 | 16.69 | **3.85** | 17.24 |
| List, the last 50 pages (deep `OFFSET`) | 2.55 | 4.34 | 25.81 | **3.79** | 25.96 |
| Product page | 2.14 | 3.60 | 1.81 | 2.75 | 3.37 |

The demo "after" column was measured before the single-round-trip read; at 20k the change took list hits from about 4.5 to 3.8 ms and product pages from 3.5 to 2.75 ms.

## Under load: 50 connections, 10 seconds

| Scenario | Demo, before | Demo, after | 20k, before | 20k, after |
|---|---|---|---|---|
| List, pages 1 to 50 | 932 req/s, p50 52 ms, p99 83 ms | 1,444 req/s, p50 34 ms, p99 49 ms | 552 req/s, p50 86 ms, p99 158 ms | **1,013 req/s, p50 47 ms, p99 79 ms** |
| List, the last 50 pages | 857 req/s, p50 56 ms | 1,313 req/s, p50 38 ms | 106 req/s, p50 443 ms, p99 730 ms | **1,028 req/s, p50 47 ms, p99 65 ms** |
| Product page | 2,064 req/s, p50 23 ms | 2,105 req/s, p50 23 ms | 1,357 req/s, p50 31 ms, p99 93 ms | 1,988 req/s, p50 24 ms, p99 36 ms |

No errors and no non-2xx responses in any run.

## What it says

- **The answer time no longer depends on the query.** With the cache warm, every list request takes about 3.8 ms whether it's page 1 or page 902, newest first or by price. Before, the price sort took 17 ms and the deep page 26 ms, because Postgres counted 18,000 rows and walked through every row before the page on each request.
- **The biggest gain is under load:** 9.7× the throughput on deep pages (106 → 1,028 req/s) and p50 from 443 to 47 ms. Without the cache, expensive queries queue for the 10 pool connections, so waits stack up. With it, Postgres runs one primary-key lookup per request.
- **On a small catalog the cache costs a single customer about a millisecond:** about 4 ms against 3 ms on the demo data. A hit is one Redis round trip plus the live stock query, and Docker Desktop's port forwarding costs about 0.8 ms per round trip (REDIS-2). That's the same price as a trivial Postgres query on 27 rows. Even so, throughput under load still rose 55%.
- **The product page is slower for one customer** (1.8 → 2.75 ms), because it's already a single indexed query, and the cache adds a round trip before the stock lookup that must stay (guide 8.2). It still gains 47% throughput under load. Caching the descriptive part is kept for that, and for when edits make the page's query heavier. It would be the first thing to drop if single-request latency mattered more than throughput.
- **A miss costs about 1.3 to 2 ms more than no cache** (6.1 against 4.8 ms on page 1): one round trip for the read, plus serializing the entry. Storing it isn't awaited. With a 60-second TTL and a catalog browsed by many customers, most requests are hits.
- **Two round trips were a measurable cost.** The first version read the generation and then the entry. Moving both into one read-only Lua script cut 0.7 to 0.8 ms from every hit.

## Where a hit's time goes

Measured on 2026-11-28 with a one-off script (not kept in the repo). It timed each part of a cached `GET /products` separately, against the running API and inside one Node process using the app's own modules. Values are the p50 of 300 runs:

| Part | Demo data (27) | 20k products |
|---|---|---|
| HTTP + Express alone (a 404: no database, no Redis) | 0.36 ms | 0.34 ms |
| **The whole request, cache HIT** | **3.43 ms** | **4.05 ms** |
| The cached read inside the process (`listPublicCached`) | 2.61 ms | 3.00 ms |
| → Redis: the Lua read, one round trip | 0.93 ms | 1.09 ms |
| → Postgres: live stock for the page's 20 ids (Sequelize `findAll`) | 1.19 ms | 1.23 ms |
| → the same stock query as raw SQL, without model instances | 0.96 ms | 1.03 ms |
| → `JSON.parse` of the stored page | 0.02 ms | 0.03 ms |
| The uncached read inside the process (list + count + serialize), as before Redis | 2.20 ms | 3.44 ms |
| Round-trip floor: Redis `PING` | 0.74 ms | 0.75 ms |
| Round-trip floor: Postgres `SELECT 1` | 0.91 ms | 0.81 ms |

**Why a hit on page 1 isn't faster than no cache:**
- **A hit makes two network round trips, and so did the old page-1 read.** Before, both trips went to Postgres (the page, then the count). Now one goes to Redis and one to Postgres for live stock, which guide 8.2 keeps out of the cache. Through Docker Desktop each trip costs 0.75 to 0.9 ms with no work at all, so the two paths cost about the same.
- **Page 1 newest-first is cheap for Postgres** (an index on `created_at`), so there was little query work to skip. The time is in round trips, Sequelize and building the response, not in Postgres.
- **Redis pays off only when it skips real query work:** the price sort and deep pages (13 to 22 ms of query work, REDIS-2), and anything that holds pool connections under load.

**Ways to make a hit faster, not done:**
- **Product page:** its id is known before the cache read, so the Redis read and the stock query could run in parallel. That would save about 1 ms per product-page hit.
- **Stock query:** raw SQL instead of `findAll` saves about 0.2 ms.
- **A real network:** on Linux, or with the API inside the compose network, a round trip is about 0.05 to 0.1 ms. Every number above would shrink, with or without Redis.
- **Caching stock** would remove the Postgres trip, but it breaks guide 8.2.

## Reproduce

```bash
npm run bench:seed -w be
npm run cache:clear -w be
npm run bench -w be -- --label "after, warm"
npm run bench -w be -- --label "after, cold" --cold --no-load
npm run bench:seed -w be -- --remove
```

For the "without cache" side on the current code, start the API with `CACHE_ENABLED=false`.
