# REDIS-2: Redis as an in-memory store, against Postgres

**Card item:** can you explain how Redis operates as an in-memory data store, and why this makes it a good choice for caching?

Measured on 2026-11-28 with `npm run bench:redis -w be` (`be/scripts/bench-redis-vs-postgres.js`). There were 20,032 products in Postgres (the bench set plus the demo catalog), and both servers were in Docker Desktop, reached from the host. Each read ran 1,000 times one after another, after 50 unmeasured ones.

| Read | mean | p50 | p95 | p99 |
|---|---|---|---|---|
| Redis `PING` (round trip only) | 0.811 ms | 0.702 ms | 0.926 ms | 3.455 ms |
| Postgres `SELECT 1` (round trip only) | 0.896 ms | 0.792 ms | 1.027 ms | 3.530 ms |
| Redis `GET` of one list page (7.3 kB of JSON) | 1.291 ms | 0.953 ms | 3.366 ms | 9.342 ms |
| Postgres, the same page (list with covers, and the count, through Sequelize) | 3.585 ms | 3.191 ms | 5.710 ms | 11.681 ms |
| Postgres, the last page (page 902, deep `OFFSET`) | 23.252 ms | 22.767 ms | 25.852 ms | 31.096 ms |

## What it says

- **The network sets the floor, and it's the same for both.** A `PING` and a `SELECT 1` each cost about 0.7 to 0.8 ms. That's Docker Desktop's port forwarding on macOS. On Linux or inside one network it's closer to 0.1 ms. "In-memory" doesn't make Redis's round trip faster than Postgres's.
- **What Redis removes is the work behind the round trip.** A `GET` is a hash-table lookup and a copy of bytes already in memory, so it costs a quarter of a millisecond above the floor. That holds for page 1 and page 902 alike, because a key is found in constant time. Postgres has to plan the query, read index and heap pages, join the covers, count the rows and throw away every row before the `OFFSET`, then Sequelize builds model instances. That's 2.4 ms above the floor on page 1, and 22 ms on page 902.
- **Why that suits a cache:** the data is already in the shape the response needs (serialized JSON), held in RAM, with one lookup per key and no query to run. In exchange, Redis gives up what Postgres is for: durability (this Redis saves nothing to disk, by choice, REDIS_DFA), constraints, transactions across tables, and queries over data it wasn't asked to store. That's why Postgres stays the source of truth and the stock figure is never taken from Redis.
- **The p99 is wider for Redis** (9.3 ms against p50 1 ms). The 7 kB value is copied through Docker's forwarding, and a few reads land on a busy moment of the host. Postgres shows the same tail.
