// The catalog's cache namespace (REDIS_DFA 1.3). Entries hold the public JSON without
// `available`; stock is always read from Postgres (guide 8.2).
const { env } = require("../../config/env");
const { defineNamespace } = require("../../shared/cache");

const catalogCache = defineNamespace("catalog", { ttlSeconds: env.cache.ttlSeconds });

/**
 * For transaction.afterCommit in every write that changes what the public list or a product
 * page shows. Awaited by the commit, so the writer's response leaves after the invalidation.
 */
const invalidateCatalog = () => catalogCache.invalidate();

module.exports = { catalogCache, invalidateCatalog };
