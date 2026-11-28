# REDIS-4: cache eviction

**Card item:** how do you handle cache eviction in Redis? What strategies does Redis provide for this?

## The setting

Compose runs Redis as a pure cache (`docker-compose.yml`):

```
redis-server --maxmemory 64mb --maxmemory-policy allkeys-lru --save "" --appendonly no
```

`allkeys-lru` lets Redis evict any key, least recently used first, once `maxmemory` is reached. It fits here because every key is disposable: an entry that's gone is a miss, and a miss reads Postgres. The other policies, and why they weren't chosen:

| Policy | Evicts | Here |
|---|---|---|
| `noeviction` (Redis's default) | Nothing. Writes fail with `OOM` | Breaks invalidation (REDIS-7) |
| `allkeys-lru` / `allkeys-lfu` | Any key, least recently / least frequently used | **Chosen** (LRU). LFU would also fit; LRU follows what customers browse now |
| `volatile-lru` / `volatile-lfu` / `volatile-ttl` | Only keys with a TTL | For a Redis that also holds keys that must never go (rate limits, sessions). Every cache entry here has a TTL, but `catalog:gen` and `cache:stats` don't, and losing them is harmless |
| `allkeys-random` / `volatile-random` | A random key | No reason to prefer it over LRU |

Redis's LRU is approximate: it samples `maxmemory-samples` keys (5) and evicts the oldest of the sample, so it needs no list of all keys. Expiry is separate from eviction. TTLs remove entries that are out of date (60 s here), and eviction removes entries that are still valid when memory runs out.

## The demo

`npm run redis:demo -w be -- eviction` on 2026-11-28, with the API running (`be/scripts/redis-memory-demo.js`). It set `maxmemory` to 4 MB above what Redis was using, then wrote 2,000 values of 10 kB into database 14:

```
Policy allkeys-lru, maxmemory 5.6 MB (was 67108864 bytes, allkeys-lru)
Before: used_memory 1.58M, evicted_keys 0
Catalog before the fill: GET /products → 200 HIT
Wrote 2000 values of 10 kB (19.5 MB) into database 14
After: used_memory 5.58M, evicted_keys 1662 (+1662), demo keys still there 341 of 2000
Catalog during the squeeze: GET /products → 200 MISS, again → 200 HIT
Product page: GET /products?page=2 → 200 MISS
catalog:gen still there
Invalidation (INCR catalog:gen): accepted
Restored maxmemory 67108864 and allkeys-lru, demo keys deleted
Catalog afterwards: GET /products → 200 MISS
```

## What it says

- Memory stayed at the limit (5.58 MB). Every write was accepted, and Redis evicted 1,662 older keys to make room. Only the most recent 341 demo values were left.
- The cached catalog page was evicted with them: the next request was a `MISS`, answered from Postgres and stored again (the request after was a `HIT`). Customers never saw an error.
- `catalog:gen` survived. It's read on every catalog request, so it's always among the most recently used keys. If it were evicted, the next read would start a new generation from the clock (REDIS_DFA 1.4), so old entries could never come back.
- Writes, including the invalidation `INCR`, kept working. That's the difference from `noeviction` (REDIS-7).
