// npm run bench:redis -w be -- [--times 1000]
//
// REDIS-2: the same data read from Redis and from Postgres, one read after another, from this
// machine to the compose containers. Five reads, each `times` times:
//   - Redis PING and Postgres SELECT 1: the round trip alone, the floor for anything else
//   - one page of the public list (20 products, as JSON) from Redis with GET
//   - the same page from Postgres: the list query with covers, and the count, through the ORM
//   - the last page from Postgres (deep OFFSET), what Redis saves most on
const { parseArgs } = require("node:util");

const Redis = require("ioredis");

const { catalogConfig } = require("../src/config/catalog");
const { env } = require("../src/config/env");
const { sequelize } = require("../src/models");
const catalogService = require("../src/modules/catalog/catalog.service");
const { toPublicProduct } = require("../src/modules/catalog/catalog.serializer");

const { values: args } = parseArgs({ options: { times: { type: "string", default: "1000" } } });
const TIMES = Number(args.times);
const KEY = "bench:redis-vs-postgres:page";

const QUERY = {
  status: "active",
  sortingParameter: catalogConfig.defaultSorting.sortingParameter,
  sortingValue: catalogConfig.defaultSorting.sortingValue,
  page: 1,
  pageSize: 20,
};

async function time(read) {
  for (let i = 0; i < 50; i += 1) await read();
  const samples = [];
  for (let i = 0; i < TIMES; i += 1) {
    const startedAt = performance.now();
    await read();
    samples.push(performance.now() - startedAt);
  }
  samples.sort((a, b) => a - b);
  const at = (p) => samples[Math.min(samples.length - 1, Math.ceil((p / 100) * samples.length) - 1)];
  return { p50: at(50), p95: at(95), p99: at(99), mean: samples.reduce((sum, ms) => sum + ms, 0) / samples.length };
}

async function main() {
  const redis = new Redis(env.redis.url);
  try {
    const page = async (query = QUERY) => {
      const { products, total } = await catalogService.listProducts(query);
      return JSON.stringify({ items: products.map((product) => toPublicProduct(product)), total });
    };
    const json = await page();
    const lastPage = Math.max(1, Math.ceil(JSON.parse(json).total / QUERY.pageSize));
    await redis.set(KEY, json, "EX", 300);

    const rows = [
      ["Redis PING (round trip only)", await time(() => redis.ping())],
      ["Postgres SELECT 1 (round trip only)", await time(() => sequelize.query("SELECT 1"))],
      [`Redis GET one page (${(json.length / 1024).toFixed(1)} kB of JSON)`, await time(() => redis.get(KEY))],
      ["Postgres, the same page (list + count, through Sequelize)", await time(() => page())],
      [`Postgres, the last page (page ${lastPage}, deep OFFSET)`, await time(() => page({ ...QUERY, page: lastPage }))],
    ];
    const [, total] = await sequelize.query("SELECT count(*)::int AS n FROM products", { plain: true }).then((r) => [r, r.n]);

    console.log(`\n${TIMES} reads each, ${total} products in Postgres, one after another:\n`);
    console.log("| Read | mean | p50 | p95 | p99 |");
    console.log("|---|---|---|---|---|");
    const ms = (value) => `${value.toFixed(3)} ms`;
    for (const [name, s] of rows) console.log(`| ${name} | ${ms(s.mean)} | ${ms(s.p50)} | ${ms(s.p95)} | ${ms(s.p99)} |`);
  } finally {
    await redis.del(KEY).catch(() => {});
    await redis.quit();
    await sequelize.close();
  }
}

main().catch((error) => {
  console.error(error.message || error);
  process.exit(1);
});
