// npm run redis:demo -w be -- eviction [--base http://localhost:8000]
// npm run redis:demo -w be -- oom      [--base http://localhost:8000]
//
// REDIS-4 and REDIS-7 on the dev Redis, with the API running. Shrinks maxmemory to just above
// what Redis uses now, fills it with 10 kB values in database 14, and reports what happened,
// then restores maxmemory and the policy, and deletes the demo keys. If the script is killed
// half-way, `docker compose restart redis` restores the compose settings.
//   eviction: allkeys-lru. Redis evicts the least recently used keys; evicted_keys rises,
//             and the catalog keeps answering.
//   oom:      noeviction. Writes are refused with OOM once memory is full. Reads still work,
//             new cache entries can't be stored, and the invalidation INCR is refused too.
const { parseArgs } = require("node:util");

const Redis = require("ioredis");

const { values: args, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    base: { type: "string", default: "http://localhost:8000" },
    redis: { type: "string", default: "redis://localhost:6379" },
  },
});
const mode = positionals[0];
const VALUE = "x".repeat(10 * 1024);
const DEMO_DB = 14;

const info = async (redis, section) =>
  Object.fromEntries(
    (await redis.info(section))
      .split(/\r?\n/)
      .filter((line) => line.includes(":") && !line.startsWith("#"))
      .map((line) => [line.slice(0, line.indexOf(":")), line.slice(line.indexOf(":") + 1)]),
  );

async function api(path) {
  try {
    const res = await fetch(`${args.base}/api/v1${path}`);
    await res.arrayBuffer();
    return `${res.status} ${res.headers.get("x-cache")}`;
  } catch (error) {
    return `unreachable (${error.message})`;
  }
}

async function main() {
  if (!["eviction", "oom"].includes(mode)) throw new Error("Say which demo: eviction or oom");
  const admin = new Redis(args.redis);
  const demo = new Redis(args.redis, { db: DEMO_DB });
  const [, savedMax] = await admin.config("GET", "maxmemory");
  const [, savedPolicy] = await admin.config("GET", "maxmemory-policy");
  const policy = mode === "eviction" ? "allkeys-lru" : "noeviction";
  const report = [];
  const say = (line) => {
    report.push(line);
    console.log(line);
  };

  try {
    await demo.flushdb();
    // A page in the cache before the squeeze, so there's something to evict or to read.
    await api("/products");
    await api("/products");
    const before = { ...(await info(admin, "memory")), ...(await info(admin, "stats")) };
    const limit = Number(before.used_memory) + (mode === "eviction" ? 4 : 1) * 1024 * 1024;
    await admin.config("SET", "maxmemory-policy", policy);
    await admin.config("SET", "maxmemory", String(limit));
    say(`Policy ${policy}, maxmemory ${(limit / 1024 / 1024).toFixed(1)} MB (was ${savedMax} bytes, ${savedPolicy})`);
    say(`Before: used_memory ${before.used_memory_human}, evicted_keys ${before.evicted_keys}`);
    say(`Catalog before the fill: GET /products → ${await api("/products")}`);

    let written = 0;
    let refused = null;
    for (let i = 0; i < 2000; i += 1) {
      try {
        await demo.set(`demo:fill:${i}`, VALUE, "EX", 300);
        written += 1;
      } catch (error) {
        refused = error.message;
        break;
      }
    }
    const after = { ...(await info(admin, "memory")), ...(await info(admin, "stats")) };
    const surviving = await demo.dbsize();
    say(`Wrote ${written} values of 10 kB (${((written * 10) / 1024).toFixed(1)} MB) into database ${DEMO_DB}`);
    if (refused) say(`Then Redis refused: ${refused}`);
    say(
      `After: used_memory ${after.used_memory_human}, evicted_keys ${after.evicted_keys} (+${Number(after.evicted_keys) - Number(before.evicted_keys)}), demo keys still there ${surviving} of ${written}`,
    );
    say(`Catalog during the squeeze: GET /products → ${await api("/products")}, again → ${await api("/products")}`);
    say(`Product page: GET /products?page=2 → ${await api("/products?page=2")}`);
    const generationKept = await admin.exists("catalog:gen");
    say(`catalog:gen ${generationKept ? "still there" : "evicted"}`);
    try {
      await admin.incr("catalog:gen");
      say("Invalidation (INCR catalog:gen): accepted");
    } catch (error) {
      say(`Invalidation (INCR catalog:gen): refused, ${error.message}`);
    }
  } finally {
    await admin.config("SET", "maxmemory", savedMax);
    await admin.config("SET", "maxmemory-policy", savedPolicy);
    await demo.flushdb();
    say(`Restored maxmemory ${savedMax} and ${savedPolicy}, demo keys deleted`);
    say(`Catalog afterwards: GET /products → ${await api("/products")}`);
    await Promise.all([admin.quit(), demo.quit()]);
  }
}

main().catch((error) => {
  console.error(error.message || error);
  process.exit(1);
});
