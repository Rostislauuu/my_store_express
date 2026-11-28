// GET /health: public, outside /api/v1, used by the compose healthcheck and monitoring.
const { Router } = require("express");

const { env } = require("../../config/env");
const { sequelize } = require("../../models");
const { pingRedis } = require("../../shared/redis");

const healthRouter = Router();

/**
 * @openapi
 * /health:
 *   get:
 *     tags: [Health]
 *     summary: Liveness, database and cache status
 *     description: "Public. Used by the compose healthcheck. Answers 503 while Postgres is unreachable. The cache is optional, so `cache: down` still answers 200 (REDIS_DFA)."
 *     responses:
 *       200:
 *         description: The API and Postgres are up. The cache field says whether Redis is.
 *         content:
 *           application/json:
 *             schema: { $ref: "#/components/schemas/Health" }
 *       503:
 *         description: The API is up, Postgres isn't.
 *         content:
 *           application/json:
 *             schema: { $ref: "#/components/schemas/Health" }
 *             example: { status: degraded, database: down, cache: up, uptimeSeconds: 12, serverNow: "2026-11-14T12:00:00.000Z" }
 */
healthRouter.get("/health", async (_req, res) => {
  let database = "up";
  const [, redisUp] = await Promise.all([
    sequelize.authenticate({ logging: false }).catch(() => {
      database = "down";
    }),
    env.cache.enabled ? pingRedis() : null,
  ]);
  res.status(database === "up" ? 200 : 503).json({
    status: database === "up" ? "ok" : "degraded",
    database,
    cache: env.cache.enabled ? (redisUp ? "up" : "down") : "disabled",
    uptimeSeconds: Math.round(process.uptime()),
    serverNow: new Date().toISOString(),
  });
});

module.exports = { healthRouter };
