// [REDIS-1] [REDIS-5] [REDIS-6] [REDIS-8] The catalog cache (REDIS_DFA): hits and misses,
// stock that's always live, invalidation after commit, the cache-aside race, the stampede,
// and Redis going away. Real Redis (database 15), flushed before each test.
const supertest = require("supertest");

const { env } = require("../../src/config/env");
const { pickTopItem } = require("../../src/modules/catalog");
const catalogService = require("../../src/modules/catalog/catalog.service");
const { defineNamespace, getCacheStats, STATS_KEY } = require("../../src/shared/cache");
const { logger } = require("../../src/shared/logger");
const { getRedis, onRedisReconnect, whenRedisReady } = require("../../src/shared/redis");
const { addLine, checkoutBody, createProduct, createUser } = require("../factories");
const { anonymous, app, as } = require("../helpers/api");
const { countQueries, resetDatabase } = require("../helpers/db");

// /health lives outside /api/v1, so it's not on the api helper's paths.
const request = (path) => supertest(app).get(path);
const redis = () => getRedis();
const generation = () => redis().get("catalog:gen");
const catalogKeys = async (kind) => (await redis().keys(`catalog:*:${kind}:*`)).sort();
const names = (res) => res.body.items.map((item) => item.name);

/** POST /staff/products with no pictures: a multipart body with just the data part. */
const createItem = (api, data) => api.post("/staff/products").field("data", JSON.stringify(data));

async function waitFor(check, timeoutMs = 2000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await check()) return true;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  return false;
}

describe("Catalog cache", () => {
  let lamp;
  let mug;

  beforeEach(async () => {
    await resetDatabase();
    lamp = await createProduct({ name: "Desk lamp", price: 6000, onHand: 5 });
    mug = await createProduct({ name: "Mug", price: 1500, onHand: 3 });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe("hits and misses [REDIS-1] [REDIS-5]", () => {
    it("answers a repeated list request from Redis, with one query for stock instead of two", async () => {
      let first;
      const missQueries = await countQueries(async () => {
        first = await anonymous().get("/products");
      });
      let second;
      const hitQueries = await countQueries(async () => {
        second = await anonymous().get("/products");
      });

      expect(first.headers["x-cache"]).to.equal("MISS");
      expect(second.headers["x-cache"]).to.equal("HIT");
      expect(missQueries).to.equal(2);
      expect(hitQueries).to.equal(1);
      expect(second.body).to.deep.equal(first.body);
      expect(names(second)).to.deep.equal(["Mug", "Desk lamp"]);
    });

    it("answers a repeated product page from Redis", async () => {
      const first = await anonymous().get(`/products/${lamp.id}`);
      let second;
      const hitQueries = await countQueries(async () => {
        second = await anonymous().get(`/products/${lamp.id}`);
      });

      expect(first.headers["x-cache"]).to.equal("MISS");
      expect(second.headers["x-cache"]).to.equal("HIT");
      expect(hitQueries).to.equal(1);
      expect(second.body).to.deep.equal(first.body);
    });

    it("keeps one entry per filter, sorting and page", async () => {
      await anonymous().get("/products");
      const byPrice = await anonymous().get("/products?sortingParameter=price&sortingValue=ASC");
      const page2 = await anonymous().get("/products?page=2&pageSize=1");

      expect(byPrice.headers["x-cache"]).to.equal("MISS");
      expect(page2.headers["x-cache"]).to.equal("MISS");
      expect(names(byPrice)).to.deep.equal(["Mug", "Desk lamp"]);
      expect(names(page2)).to.deep.equal(["Desk lamp"]);
      expect(await catalogKeys("list")).to.have.length(3);
    });

    it("shares one entry between two spellings of the same instant", async () => {
      await anonymous().get("/products?createdFrom=2026-01-01T02:00:00%2B02:00");
      const same = await anonymous().get("/products?createdFrom=2026-01-01T00:00:00.000Z");

      expect(same.headers["x-cache"]).to.equal("HIT");
    });

    it("never caches a 404", async () => {
      const res = await anonymous().get("/products/999999");

      expect(res.status).to.equal(404);
      expect(await catalogKeys("product")).to.deep.equal([]);
    });

    it("counts hits and misses per kind, shared through Redis", async () => {
      await anonymous().get("/products");
      await anonymous().get("/products");
      await anonymous().get("/products");
      await anonymous().get(`/products/${mug.id}`);

      await waitFor(async () => Number(await redis().hget(STATS_KEY, "catalog:list:hit")) === 2);
      const stats = await getCacheStats();
      expect(stats.status).to.equal("up");
      expect(stats.counters).to.deep.equal([
        { namespace: "catalog:list", hits: 2, misses: 1, hitRatio: 2 / 3 },
        { namespace: "catalog:product", hits: 0, misses: 1, hitRatio: 0 },
      ]);
      expect(stats.redis).to.include({ maxMemoryPolicy: "allkeys-lru" });
      expect(stats.redis.keys).to.be.greaterThan(0);
    });

    it("stores entries with the configured TTL", async () => {
      await anonymous().get("/products");
      const [key] = await catalogKeys("list");

      const ttl = await redis().pttl(key);
      expect(ttl).to.be.within(1, env.cache.ttlSeconds * 1000);
    });

    it("never stores available: stock isn't in the cache at all [guide 8.2]", async () => {
      await anonymous().get("/products");
      await anonymous().get(`/products/${lamp.id}`);
      const [listKey] = await catalogKeys("list");
      const [productKey] = await catalogKeys("product");

      const list = JSON.parse(await redis().get(listKey));
      const product = JSON.parse(await redis().get(productKey));
      expect(list.items.every((item) => !("available" in item))).to.equal(true);
      expect(product).to.not.have.property("available");
      expect(product).to.include({ name: "Desk lamp", priceCents: 6000 });
    });
  });

  describe("stock is always live [REDIS-6] [CART-6]", () => {
    it("shows units taken by a checkout on cached pages at once, without a miss", async () => {
      await anonymous().get("/products");
      await anonymous().get(`/products/${lamp.id}`);
      const customer = await createUser();
      await addLine(customer, lamp, 2);
      const checkout = await as(customer).post("/cart/checkout").send(checkoutBody([{ product: lamp, quantity: 2 }]));
      expect(checkout.status).to.equal(201);

      const list = await anonymous().get("/products");
      const page = await anonymous().get(`/products/${lamp.id}`);

      expect(list.headers["x-cache"]).to.equal("HIT");
      expect(page.headers["x-cache"]).to.equal("HIT");
      expect(list.body.items.find((item) => item.id === Number(lamp.id)).available).to.equal(3);
      expect(page.body.product.available).to.equal(3);
    });
  });

  describe("invalidation [REDIS-6]", () => {
    it("a staff create clears the list before its 201 is sent", async () => {
      const staff = await createUser({ role: "staff" });
      await anonymous().get("/products");

      const created = await createItem(as(staff), { name: "Tote", priceCents: 2500, onHand: 4 });
      const list = await anonymous().get("/products");

      expect(created.status).to.equal(201);
      expect(list.headers["x-cache"]).to.equal("MISS");
      expect(names(list)).to.deep.equal(["Tote", "Mug", "Desk lamp"]);
    });

    it("a rolled-back create leaves the generation alone", async () => {
      const staff = await createUser({ role: "staff" });
      await anonymous().get("/products");
      const before = await generation();

      const taken = await createItem(as(staff), { name: "Mug", priceCents: 2500, onHand: 4 });

      expect(taken.status).to.equal(409);
      expect(await generation()).to.equal(before);
      expect((await anonymous().get("/products")).headers["x-cache"]).to.equal("HIT");
    });

    it("pick-top-item moves isTop on cached pages [CRON-2]", async () => {
      await lamp.update({ isTop: true });
      const before = await anonymous().get(`/products/${mug.id}`);
      expect(before.body.product.isTop).to.equal(false);

      await pickTopItem();
      const after = await anonymous().get(`/products/${mug.id}`);
      const list = await anonymous().get("/products");

      expect(after.headers["x-cache"]).to.equal("MISS");
      expect(after.body.product.isTop).to.equal(true);
      expect(list.body.items.map((item) => [item.name, item.isTop])).to.deep.equal([
        ["Mug", true],
        ["Desk lamp", false],
      ]);
    });

    it("closes the cache-aside race: rows read before a commit are stored where nobody reads", async () => {
      const staff = await createUser({ role: "staff" });
      const original = catalogService.listProducts;
      let loaded;
      const loadedOldRows = new Promise((resolve) => {
        loaded = resolve;
      });
      let release;
      const gate = new Promise((resolve) => {
        release = resolve;
      });
      vi.spyOn(catalogService, "listProducts").mockImplementationOnce(async (...args) => {
        const result = await original(...args);
        loaded();
        await gate;
        return result;
      });

      const slow = anonymous().get("/products").then((res) => res);
      await loadedOldRows;
      const generationSeen = await generation();
      await createItem(as(staff), { name: "Tote", priceCents: 2500, onHand: 4 });
      release();
      const slowRes = await slow;
      const next = await anonymous().get("/products");

      expect(names(slowRes)).to.deep.equal(["Mug", "Desk lamp"]);
      expect(await waitFor(async () => (await redis().keys(`catalog:${generationSeen}:list:*`)).length === 1)).to.equal(
        true,
      );
      expect(next.headers["x-cache"]).to.equal("MISS");
      expect(names(next)).to.deep.equal(["Tote", "Mug", "Desk lamp"]);
    });

    it("starts a missing generation from the clock, never from 0", async () => {
      await redis().del("catalog:gen");
      const before = Date.now();

      await anonymous().get("/products");

      expect(Number(await generation())).to.be.within(before, Date.now());
    });
  });

  describe("the stampede [REDIS-8]", () => {
    it("runs one load for 20 concurrent misses on one key", async () => {
      const namespace = defineNamespace("stampede-test", { ttlSeconds: 30 });
      let loads = 0;
      const load = async () => {
        loads += 1;
        await new Promise((resolve) => setTimeout(resolve, 100));
        return { value: 42 };
      };

      const results = await Promise.all(Array.from({ length: 20 }, () => namespace.read("thing", "one", load)));

      expect(loads).to.equal(1);
      expect(results.every(({ value, cache }) => value.value === 42 && cache === "MISS")).to.equal(true);
      expect((await namespace.read("thing", "one", load)).cache).to.equal("HIT");
    });
  });

  describe("Redis unavailable [REDIS-8]", () => {
    it("serves from Postgres, keeps /health at 200, and invalidates on reconnect", async () => {
      const warn = vi.spyOn(logger, "warn");
      const reconnected = vi.fn(() => {
        throw new Error("a failing reconnect handler is logged, not thrown");
      });
      onRedisReconnect(reconnected);
      await anonymous().get("/products");
      const before = await generation();
      const staff = await createUser({ role: "staff" });

      redis().disconnect();
      try {
        const list = await anonymous().get("/products");
        const again = await anonymous().get("/products");
        const page = await anonymous().get(`/products/${lamp.id}`);
        const health = await request("/health");
        const created = await createItem(as(staff), { name: "Tote", priceCents: 2500, onHand: 4 });
        const stats = await getCacheStats();

        expect([list.status, list.headers["x-cache"]]).to.deep.equal([200, "BYPASS"]);
        expect(names(again)).to.deep.equal(["Mug", "Desk lamp"]);
        expect([page.status, page.headers["x-cache"]]).to.deep.equal([200, "BYPASS"]);
        expect(created.status).to.equal(201);
        expect(stats).to.include({ status: "down", redis: null });
        // The first request may still see the closing socket as ready: a failed command, not a bypass.
        expect(stats.process.bypassed + stats.process.failures).to.be.at.least(3);
        expect(warn.mock.calls.some(([message]) => message.includes("not invalidated"))).to.equal(true);
        expect(health.status).to.equal(200);
      } finally {
        redis().connect().catch(() => {});
      }

      expect(await whenRedisReady(2000)).to.equal(true);
      expect(await waitFor(async () => (await generation()) !== before)).to.equal(true);
      expect(await waitFor(() => reconnected.mock.calls.length > 0)).to.equal(true);
      const list = await anonymous().get("/products");
      expect(list.headers["x-cache"]).to.equal("MISS");
      expect(names(list)).to.deep.equal(["Tote", "Mug", "Desk lamp"]);
    });

    it("logs an outage once however many errors it brings, and the recovery once", async () => {
      const warn = vi.spyOn(logger, "warn");
      const info = vi.spyOn(logger, "info");
      for (let i = 0; i < 5; i += 1) redis().emit("error", Object.assign(new Error("connect ECONNREFUSED"), { code: "ECONNREFUSED" }));
      redis().emit("ready");
      redis().emit("ready");

      const outages = warn.mock.calls.filter(([message]) => message.startsWith("Redis unavailable"));
      const recoveries = info.mock.calls.filter(([message]) => message.startsWith("Redis reachable"));
      expect(outages).to.have.length(1);
      expect(outages[0][0]).to.include("(ECONNREFUSED)").and.include(":6379/15");
      expect(recoveries).to.have.length(1);
    });

    it("reports cache: down on /health while Redis is unreachable", async () => {
      redis().disconnect();
      try {
        const health = await request("/health");
        expect(health.status).to.equal(200);
        expect(health.body).to.include({ status: "ok", database: "up", cache: "down" });
      } finally {
        redis().connect().catch(() => {});
        await whenRedisReady(2000);
      }
      expect((await request("/health")).body.cache).to.equal("up");
    });

    it("answers from Postgres when a Redis command fails, and counts it", async () => {
      await anonymous().get("/products");
      vi.spyOn(redis(), "cacheRead").mockRejectedValueOnce(new Error("Command timed out"));
      const before = (await getCacheStats()).process.failures;

      const res = await anonymous().get("/products");

      expect([res.status, res.headers["x-cache"]]).to.deep.equal([200, "BYPASS"]);
      expect(names(res)).to.deep.equal(["Mug", "Desk lamp"]);
      expect((await getCacheStats()).process.failures).to.equal(before + 1);
    });

    it("treats a refused invalidation as a failure, never as an error for the writer", async () => {
      vi.spyOn(redis(), "multi").mockReturnValueOnce({
        set() {
          return this;
        },
        incr() {
          return this;
        },
        exec: async () => [[new Error("OOM command not allowed when used memory > 'maxmemory'.")], [null, 1]],
      });
      const staff = await createUser({ role: "staff" });

      const created = await createItem(as(staff), { name: "Tote", priceCents: 2500, onHand: 4 });

      expect(created.status).to.equal(201);
    });
  });

  describe("CACHE_ENABLED=false [REDIS-8]", () => {
    it("never calls Redis, answers BYPASS, and /health says disabled", async () => {
      env.cache.enabled = false;
      const get = vi.spyOn(redis(), "sendCommand");
      try {
        const list = await anonymous().get("/products");
        const health = await request("/health");
        const stats = await getCacheStats();
        const staff = await createUser({ role: "staff" });
        const created = await createItem(as(staff), { name: "Tote", priceCents: 2500, onHand: 4 });

        expect(list.headers["x-cache"]).to.equal("BYPASS");
        expect(health.body.cache).to.equal("disabled");
        expect(stats.status).to.equal("disabled");
        expect(created.status).to.equal(201);
        expect(get).not.toHaveBeenCalled();
      } finally {
        env.cache.enabled = true;
      }
    });
  });
});
