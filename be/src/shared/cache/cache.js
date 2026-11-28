// Cache-aside over Redis (REDIS_DFA 4.1). A namespace keeps a generation number in
// `<name>:gen` and stores entries as `<name>:<gen>:<kind>:<key>`. invalidate() increments
// the generation, so every older entry is unreachable at once and expires on its TTL. That
// also closes the cache-aside race: a load that read old rows before a commit stores them
// under the old generation, which no later request reads.
//
// Every Redis failure means "answer from Postgres": a read reports BYPASS, a write is skipped.
const { env } = require("../../config/env");
const { logger } = require("../logger");
const { getRedis, isRedisReady, onRedisReconnect, whenRedisReady } = require("../redis");

const STATS_KEY = "cache:stats";

// The generation and the entry in one round trip (REDIS_DFA 1.4): measured on Docker Desktop
// at about 0.8 ms per round trip, which was most of a hit's cost. Read-only (no-writes), so it
// still runs when a full `noeviction` Redis refuses writes. Builds the entry's key from the
// generation, which is fine on one Redis and would need hash tags on a cluster.
const READ_SCRIPT = `#!lua flags=no-writes
local generation = redis.call('GET', KEYS[1])
if not generation then return {false, false} end
return {generation, redis.call('GET', ARGV[1] .. generation .. ARGV[2])}`;
// defineCommand is per client, and tests create a new client after closeRedis().
const scripted = new WeakSet();

function readCommand(redis) {
  if (!scripted.has(redis)) {
    redis.defineCommand("cacheRead", { numberOfKeys: 1, lua: READ_SCRIPT });
    scripted.add(redis);
  }
  return redis;
}
const FAILURE_LOG_EVERY_MS = 60_000;
const INVALIDATE_WAIT_MS = 1000;

// This process only: Redis can't count what happened while it was unreachable.
const processStats = { bypassed: 0, failures: 0 };
const namespaces = [];
let lastFailureLog = 0;
let failuresSinceLog = 0;

// Logged at most once a minute, with a count, so an outage under load is one line, not thousands.
function noteFailure(error) {
  processStats.failures += 1;
  failuresSinceLog += 1;
  const now = Date.now();
  if (now - lastFailureLog < FAILURE_LOG_EVERY_MS) return;
  logger.warn(
    `cache: Redis command failed (${error.message}); answered from Postgres. ${failuresSinceLog} failure(s) since the last report`,
  );
  lastFailureLog = now;
  failuresSinceLog = 0;
}

// Not awaited: a lost count never slows a response.
function count(redis, field) {
  redis.hincrby(STATS_KEY, field, 1).catch(() => {});
}

/**
 * @param {string} name e.g. "catalog"
 * @param {{ ttlSeconds: number }} options
 * @returns {{ read: Function, invalidate: Function, name: string }}
 */
function defineNamespace(name, { ttlSeconds }) {
  const genKey = `${name}:gen`;
  // Concurrent misses for one key in this process share one load (the stampede, REDIS-8).
  const inflight = new Map();

  // A missing generation (a fresh or evicted Redis) starts from the clock, never from 0,
  // so it can't repeat a generation whose entries still exist.
  async function startGeneration(redis) {
    await redis.set(genKey, String(Date.now()), "NX");
    return redis.get(genKey);
  }

  function loadOnce(redis, key, load, project) {
    const running = inflight.get(key);
    if (running) return running;
    const promise = (async () => {
      const value = await load();
      redis.set(key, JSON.stringify(project(value)), "EX", ttlSeconds).catch(noteFailure);
      return value;
    })().finally(() => inflight.delete(key));
    inflight.set(key, promise);
    return promise;
  }

  /**
   * @param {string} kind what the entry is, for its key and its counters ("list", "product")
   * @param {string} key  identifies the entry within its kind
   * @param {() => Promise<any>} load reads Postgres; runs on a miss or when Redis is unavailable
   * @param {{ project?: (value) => any }} options project: what to store, if not the whole value
   * @returns {Promise<{ value: any, cache: "HIT" | "MISS" | "BYPASS" }>} a HIT's value is the stored one
   */
  async function read(kind, key, load, { project = (value) => value } = {}) {
    if (!env.cache.enabled) return { value: await load(), cache: "BYPASS" };
    if (!isRedisReady()) {
      processStats.bypassed += 1;
      return { value: await load(), cache: "BYPASS" };
    }

    const redis = getRedis();
    let entryKey;
    try {
      let [generation, stored] = await readCommand(redis).cacheRead(genKey, `${name}:`, `:${kind}:${key}`);
      if (generation === null) generation = await startGeneration(redis);
      entryKey = `${name}:${generation}:${kind}:${key}`;
      if (stored !== null) {
        count(redis, `${name}:${kind}:hit`);
        return { value: JSON.parse(stored), cache: "HIT" };
      }
    } catch (error) {
      noteFailure(error);
      return { value: await load(), cache: "BYPASS" };
    }

    count(redis, `${name}:${kind}:miss`);
    return { value: await loadOnce(redis, entryKey, load, project), cache: "MISS" };
  }

  /**
   * Makes every entry of the namespace unreachable. Waits up to a second for a connection,
   * because a script or a worker that just started may not be connected yet. Never throws:
   * a failed invalidation is logged, and the TTL bounds the staleness.
   * @returns {Promise<boolean>} whether the generation moved
   */
  async function invalidate() {
    if (!env.cache.enabled) return false;
    if (!(await whenRedisReady(INVALIDATE_WAIT_MS))) {
      logger.warn(`cache: ${name} not invalidated, Redis isn't connected. Entries expire within ${ttlSeconds} s`);
      return false;
    }
    try {
      const results = await getRedis().multi().set(genKey, String(Date.now()), "NX").incr(genKey).exec();
      const failed = results?.find(([error]) => error);
      if (failed) throw failed[0];
      return true;
    } catch (error) {
      noteFailure(error);
      logger.warn(`cache: ${name} not invalidated (${error.message}). Entries expire within ${ttlSeconds} s`);
      return false;
    }
  }

  const namespace = { name, ttlSeconds, read, invalidate };
  namespaces.push(namespace);
  onRedisReconnect(invalidate);
  return namespace;
}

// INFO answers "field:value" lines under "# Section" headings.
function parseInfo(text) {
  const fields = {};
  for (const line of text.split(/\r?\n/)) {
    const at = line.indexOf(":");
    if (at > 0 && !line.startsWith("#")) fields[line.slice(0, at)] = line.slice(at + 1);
  }
  return fields;
}

const ratio = (hits, misses) => (hits + misses === 0 ? null : hits / (hits + misses));

/** For the staff dashboard (REDIS-5, REDIS-9). Never throws. */
async function getCacheStats() {
  const base = {
    status: !env.cache.enabled ? "disabled" : isRedisReady() ? "up" : "down",
    ttlSeconds: env.cache.ttlSeconds,
    process: { ...processStats },
    counters: [],
    redis: null,
  };
  if (base.status !== "up") return base;

  try {
    const redis = getRedis();
    const [stats, info, keys] = await Promise.all([redis.hgetall(STATS_KEY), redis.info(), redis.dbsize()]);
    const counters = new Map();
    for (const [field, value] of Object.entries(stats)) {
      const at = field.lastIndexOf(":");
      const entry = counters.get(field.slice(0, at)) ?? { hits: 0, misses: 0 };
      entry[field.slice(at + 1) === "hit" ? "hits" : "misses"] = Number(value);
      counters.set(field.slice(0, at), entry);
    }
    const fields = parseInfo(info);
    const keyspaceHits = Number(fields.keyspace_hits ?? 0);
    const keyspaceMisses = Number(fields.keyspace_misses ?? 0);
    return {
      ...base,
      counters: [...counters]
        .map(([namespace, { hits, misses }]) => ({ namespace, hits, misses, hitRatio: ratio(hits, misses) }))
        .sort((a, b) => a.namespace.localeCompare(b.namespace)),
      redis: {
        version: fields.redis_version,
        uptimeSeconds: Number(fields.uptime_in_seconds ?? 0),
        keys,
        usedMemory: fields.used_memory_human,
        peakMemory: fields.used_memory_peak_human,
        maxMemory: fields.maxmemory_human,
        maxMemoryPolicy: fields.maxmemory_policy,
        evictedKeys: Number(fields.evicted_keys ?? 0),
        expiredKeys: Number(fields.expired_keys ?? 0),
        keyspaceHits,
        keyspaceMisses,
        keyspaceHitRatio: ratio(keyspaceHits, keyspaceMisses),
        opsPerSecond: Number(fields.instantaneous_ops_per_sec ?? 0),
        connectedClients: Number(fields.connected_clients ?? 0),
      },
    };
  } catch (error) {
    noteFailure(error);
    return { ...base, status: "down" };
  }
}

module.exports = { defineNamespace, getCacheStats, STATS_KEY };
