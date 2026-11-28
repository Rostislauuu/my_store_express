// npm run bench -w be -- --label before [--base http://localhost:8000] [--requests 300]
//                        [--duration 10] [--connections 50] [--out results.json] [--no-load]
//                        [--cold [--redis redis://localhost:6379]]
//
// Measures how long the public catalog takes to answer (REDIS_DFA, REDIS-3), against an API
// that's already running. Two parts:
//   1. Latency: one client, requests one after another, so each number is the time a single
//      customer waits. Every scenario first sends one full rotation unmeasured (warm-up), then
//      `requests` measured ones. Samples are grouped by the X-Cache header when the API sends
//      one, so cache hits and misses are reported separately.
//   2. Load: autocannon with `connections` clients for `duration` seconds: throughput, and
//      latency when requests queue.
// Run it twice on the same data (npm run bench:seed -w be) to compare: CACHE_ENABLED=false
// against true, or before and after a change. --cold increments the catalog's cache generation
// before every measured request, so each one is a miss: the cost of the miss path.
const { parseArgs } = require("node:util");
const { writeFileSync } = require("node:fs");

const autocannon = require("autocannon");

const { values: args } = parseArgs({
  options: {
    label: { type: "string", default: "run" },
    base: { type: "string", default: "http://localhost:8000" },
    requests: { type: "string", default: "300" },
    duration: { type: "string", default: "10" },
    connections: { type: "string", default: "50" },
    out: { type: "string" },
    "no-load": { type: "boolean", default: false },
    cold: { type: "boolean", default: false },
    redis: { type: "string", default: "redis://localhost:6379" },
  },
});

const API = `${args.base.replace(/\/+$/, "")}/api/v1`;
// Only for --cold. Required lazily, so the plain benchmark needs no Redis.
const coldRedis = args.cold ? new (require("ioredis"))(args.redis) : null;
const REQUESTS = Number(args.requests);
const ROTATION = 50;

const percentile = (sorted, p) => sorted[Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1)];

function summarize(samples) {
  const sorted = [...samples].sort((a, b) => a - b);
  const mean = sorted.reduce((sum, ms) => sum + ms, 0) / sorted.length;
  return {
    n: sorted.length,
    mean: mean,
    p50: percentile(sorted, 50),
    p95: percentile(sorted, 95),
    p99: percentile(sorted, 99),
    max: sorted[sorted.length - 1],
  };
}

async function getJson(path) {
  const res = await fetch(`${API}${path}`);
  if (!res.ok) throw new Error(`GET ${path} answered ${res.status}`);
  return res.json();
}

// Paths that rotate, so the run isn't one hot row (or, with Redis, one hot key).
async function buildScenarios() {
  const first = await getJson("/products?pageSize=50");
  const lastPage = Math.max(1, Math.ceil(first.total / 20));
  const pages = Array.from({ length: ROTATION }, (_, i) => (i % lastPage) + 1);
  const ids = first.items.map((item) => item.id);
  if (ids.length === 0) throw new Error("No active products: seed some first (npm run bench:seed -w be).");
  return {
    totalActive: first.total,
    scenarios: [
      { name: "list, page 1 (the home page)", paths: ["/products"] },
      { name: "list, pages 1-50, newest first", paths: pages.map((page) => `/products?page=${page}`) },
      {
        name: "list, pages 1-50, by price",
        paths: pages.map((page) => `/products?sortingParameter=price&sortingValue=ASC&page=${page}`),
      },
      {
        name: "list, last 50 pages (deep OFFSET)",
        paths: pages.map((_, i) => `/products?page=${Math.max(1, lastPage - i)}`),
      },
      { name: "product page, 50 products", paths: ids.map((id) => `/products/${id}`) },
    ],
  };
}

async function timeOne(path) {
  const startedAt = performance.now();
  const res = await fetch(`${API}${path}`);
  await res.arrayBuffer();
  const ms = performance.now() - startedAt;
  if (!res.ok) throw new Error(`GET ${path} answered ${res.status}`);
  return { ms, cache: res.headers.get("x-cache") ?? "none" };
}

async function measureLatency(scenario) {
  for (const path of scenario.paths) await timeOne(path);
  const all = [];
  const byCache = {};
  for (let i = 0; i < REQUESTS; i += 1) {
    if (coldRedis) await coldRedis.incr("catalog:gen");
    const { ms, cache } = await timeOne(scenario.paths[i % scenario.paths.length]);
    all.push(ms);
    (byCache[cache] ??= []).push(ms);
  }
  return {
    all: summarize(all),
    byCache: Object.fromEntries(Object.entries(byCache).map(([cache, samples]) => [cache, summarize(samples)])),
  };
}

function measureLoad(scenario) {
  let next = 0;
  return new Promise((resolve, reject) => {
    autocannon(
      {
        url: args.base,
        connections: Number(args.connections),
        duration: Number(args.duration),
        requests: [
          {
            setupRequest: (req) => {
              const path = scenario.paths[next % scenario.paths.length];
              next += 1;
              return { ...req, path: `/api/v1${path}` };
            },
          },
        ],
      },
      (error, result) => (error ? reject(error) : resolve(result)),
    );
  }).then((result) => ({
    requestsPerSecond: result.requests.average,
    p50: result.latency.p50,
    p97_5: result.latency.p97_5,
    p99: result.latency.p99,
    errors: result.errors + result.timeouts,
    non2xx: result.non2xx,
  }));
}

const ms = (value) => `${value.toFixed(2)} ms`;

async function main() {
  const health = await fetch(`${args.base}/health`).then((res) => res.json());
  const { totalActive, scenarios } = await buildScenarios();
  console.log(
    `\n${args.label}: ${totalActive} active products, cache ${health.cache ?? "not built"}${args.cold ? ", cold (every request a miss)" : ""}`,
  );

  const results = [];
  for (const scenario of scenarios) {
    const latency = await measureLatency(scenario);
    results.push({ scenario: scenario.name, latency });
  }

  console.log(`\nLatency, one client, ${REQUESTS} requests per scenario after a warm-up:\n`);
  console.log("| Scenario | X-Cache | n | mean | p50 | p95 | p99 | max |");
  console.log("|---|---|---|---|---|---|---|---|");
  for (const { scenario, latency } of results) {
    for (const [cache, s] of Object.entries(latency.byCache)) {
      console.log(`| ${scenario} | ${cache} | ${s.n} | ${ms(s.mean)} | ${ms(s.p50)} | ${ms(s.p95)} | ${ms(s.p99)} | ${ms(s.max)} |`);
    }
  }

  if (!args["no-load"] && !args.cold) {
    const loadScenarios = [scenarios[1], scenarios[3], scenarios[4]];
    console.log(`\nLoad, ${args.connections} connections for ${args.duration} s:\n`);
    console.log("| Scenario | req/s | p50 | p97.5 | p99 | errors | non-2xx |");
    console.log("|---|---|---|---|---|---|---|");
    for (const scenario of loadScenarios) {
      const load = await measureLoad(scenario);
      results.find((result) => result.scenario === scenario.name).load = load;
      console.log(
        `| ${scenario.name} | ${Math.round(load.requestsPerSecond)} | ${load.p50} ms | ${load.p97_5} ms | ${load.p99} ms | ${load.errors} | ${load.non2xx} |`,
      );
    }
  }

  if (args.out) {
    writeFileSync(args.out, JSON.stringify({ label: args.label, totalActive, health, results }, null, 2));
    console.log(`\nSaved to ${args.out}`);
  }
}

main()
  .then(() => coldRedis?.quit())
  .catch((error) => {
    console.error(error.message || error);
    process.exit(1);
  });
