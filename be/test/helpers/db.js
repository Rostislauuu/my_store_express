const { QueryTypes } = require("sequelize");

const { env } = require("../../src/config/env");
const { sequelize } = require("../../src/models");
const { getRedis, whenRedisReady } = require("../../src/shared/redis");

// Empties every table between tests. Ids keep counting up (no RESTART IDENTITY), so
// in-memory rate limits keyed by user id never carry over to another test's user.
// Also empties the test cache, so no test reads a page cached by the one before it.
async function resetDatabase() {
  await Promise.all([
    sequelize.query(
      `TRUNCATE reservation_items, reservations, cart_items, carts, product_images, products,
                email_outbox, audit_events, auth_tokens, sessions, users, job_runs CASCADE`,
    ),
    resetCache(),
  ]);
}

// Only ever the test database: test/setup.js points REDIS_URL at /15. Without Redis the
// catalog answers from Postgres, so tests that aren't about the cache still pass.
async function resetCache() {
  if (!env.isTest) throw new Error("resetCache runs only in tests");
  if (!(await whenRedisReady(2000))) return;
  const redis = getRedis();
  if ((redis.options.db ?? 0) === 0) throw new Error("Refusing to flush Redis database 0: set TEST_REDIS_URL to a test database");
  await redis.flushdb();
}

function selectOne(sql, replacements) {
  return sequelize.query(sql, { replacements, type: QueryTypes.SELECT }).then(([row]) => row);
}

function selectAll(sql, replacements) {
  return sequelize.query(sql, { replacements, type: QueryTypes.SELECT });
}

// Counts the queries a function sends (SEQ-9: GET /cart must not be N+1).
async function countQueries(fn) {
  const original = sequelize.query;
  let count = 0;
  sequelize.query = function countedQuery(...args) {
    count += 1;
    return original.apply(this, args);
  };
  try {
    await fn();
  } finally {
    sequelize.query = original;
  }
  return count;
}

module.exports = { resetDatabase, resetCache, selectOne, selectAll, countQueries };
