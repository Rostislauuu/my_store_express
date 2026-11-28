// One Redis connection per process (REDIS_DFA 4.1). Redis is optional: nothing waits for it.
// Commands fail at once while disconnected (no offline queue) and after commandTimeoutMs when
// Redis is slow, so a caller can answer from Postgres instead. The client reconnects on its
// own, with a backoff of 200 ms steps up to 5 s.
const Redis = require("ioredis");

const { env } = require("../../config/env");
const { logger } = require("../logger");

let client = null;
let everReady = false;
// True from the first failure of an outage until the next "ready", so each outage is
// logged once, and so is the recovery.
let outage = false;
const reconnectHandlers = [];

// host:port only: a REDIS_URL can carry a password.
const where = () => `${client.options.host}:${client.options.port}/${client.options.db ?? 0}`;

function reportOutage(reason) {
  if (outage) return;
  outage = true;
  logger.warn(`Redis unavailable at ${where()} (${reason}). The catalog is served from Postgres until it's back.`);
}

async function onReady() {
  const reconnected = everReady;
  if (!everReady || outage) logger.info(`Redis reachable at ${where()}`);
  everReady = true;
  outage = false;
  // Anything this process invalidated while disconnected was lost (REDIS_DFA 1.4).
  if (reconnected) {
    for (const handler of reconnectHandlers) {
      try {
        await handler();
      } catch (error) {
        logger.warn(`Redis reconnect handler failed: ${error.message}`);
      }
    }
  }
}

/** The process's client, created and connecting on first use. */
function getRedis() {
  if (client) return client;
  client = new Redis(env.redis.url, {
    lazyConnect: true,
    enableOfflineQueue: false,
    maxRetriesPerRequest: 1,
    commandTimeout: env.redis.commandTimeoutMs,
    connectTimeout: 2000,
    retryStrategy: (times) => Math.min(times * 200, 5000),
  });
  client.on("ready", onReady);
  // Without a listener ioredis prints every failed reconnect as an unhandled error.
  client.on("error", (error) => reportOutage(error.code ?? error.message));
  client.on("close", () => {
    if (everReady && client?.status !== "end") reportOutage("connection closed");
  });
  // Errors arrive through the "error" event above.
  client.connect().catch(() => {});
  return client;
}

const isRedisReady = () => client?.status === "ready";

/** Resolves true once connected, or false after `ms`. For writes, which are rare and may wait. */
function whenRedisReady(ms) {
  const redis = getRedis();
  if (redis.status === "ready") return Promise.resolve(true);
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      redis.off("ready", ready);
      resolve(false);
    }, ms);
    function ready() {
      clearTimeout(timer);
      resolve(true);
    }
    redis.once("ready", ready);
  });
}

/** For /health: true only if Redis answers now. */
async function pingRedis() {
  if (!isRedisReady()) return false;
  try {
    return (await client.ping()) === "PONG";
  } catch {
    return false;
  }
}

/** Work to redo after a reconnect, such as an invalidation that may have been lost. */
function onRedisReconnect(handler) {
  reconnectHandlers.push(handler);
}

async function closeRedis() {
  if (!client) return;
  const closing = client;
  client = null;
  everReady = false;
  outage = false;
  try {
    await closing.quit();
  } catch {
    closing.disconnect();
  }
}

module.exports = { getRedis, isRedisReady, whenRedisReady, pingRedis, onRedisReconnect, closeRedis };
