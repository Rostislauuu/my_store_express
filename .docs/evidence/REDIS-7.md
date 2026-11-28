# REDIS-7: when the cache is full

**Card item:** how do you handle situations where the Redis cache becomes full or runs out of memory?

## The demo

`npm run redis:demo -w be -- oom` on 2026-11-28, with the API running (`be/scripts/redis-memory-demo.js`). It switched Redis to `noeviction` with `maxmemory` 1 MB above use, then wrote 10 kB values into database 14 until Redis refused:

```
Policy noeviction, maxmemory 2.6 MB (was 67108864 bytes, allkeys-lru)
Before: used_memory 1.64M, evicted_keys 1667
Catalog before the fill: GET /products → 200 HIT
Wrote 87 values of 10 kB (0.8 MB) into database 14
Then Redis refused: OOM command not allowed when used memory > 'maxmemory'.
After: used_memory 2.64M, evicted_keys 1667 (+0), demo keys still there 87 of 87
Catalog during the squeeze: GET /products → 200 HIT, again → 200 HIT
Product page: GET /products?page=2 → 200 MISS
catalog:gen still there
Invalidation (INCR catalog:gen): refused, OOM command not allowed when used memory > 'maxmemory'.
Restored maxmemory 67108864 and allkeys-lru, demo keys deleted
Catalog afterwards: GET /products → 200 HIT
```

## What it says

- **The app kept working.** A cached page was still a `HIT`, because the read is a Lua script flagged `no-writes`, which Redis runs even when it refuses writes. A page that wasn't cached (`page=2`) was a `MISS` answered from Postgres. Storing it failed with `OOM`, which the cache counts as a failure and ignores, since storing isn't awaited (`shared/cache/cache.js`). No request failed.
- **Invalidation stopped.** `INCR catalog:gen` was refused like every other write. If staff had created an item then, cached pages would have shown the old list until their TTL ran out (60 s at most). The API logs the refused invalidation, and the create still answers `201` (tested in `catalog-cache.test.js`).
- **That's why this Redis runs `allkeys-lru`, not `noeviction`.** With LRU a full cache evicts old entries and keeps accepting writes, including the invalidation (REDIS-4). `noeviction` is right for data that must not disappear, such as rate-limit counters or a queue, and that's why those don't share this Redis (REDIS_DFA, question 1).

## How a full cache is handled here, in order

1. **Prevent it.** `maxmemory 64mb` is a cap far above what the catalog needs (a page is about 7 kB), TTLs of 60 s remove entries that are out of date, and `allkeys-lru` makes room when the cap is reached anyway.
2. **Survive it.** Every Redis error and every command over 200 ms falls back to Postgres (`X-Cache: BYPASS`), and failed stores are ignored. Customers see slower pages, not errors.
3. **See it.** The staff dashboard shows `used_memory` against `maxmemory`, the policy, `evicted_keys`, and this process's failure count. A rising eviction rate with a falling hit ratio means the cap is too small for the working set: raise `maxmemory`, shorten the TTL, or cache less.
