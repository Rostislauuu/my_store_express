// GET /health: public, outside /api/v1, used by the compose healthcheck and monitoring.
const { Router } = require("express");

const { sequelize } = require("../../models");

const healthRouter = Router();

/**
 * @openapi
 * /health:
 *   get:
 *     tags: [Health]
 *     summary: Liveness and database status
 *     description: Public. Used by the compose healthcheck. Answers 503 while Postgres is unreachable.
 *     responses:
 *       200:
 *         description: The API and Postgres are up.
 *         content:
 *           application/json:
 *             schema: { $ref: "#/components/schemas/Health" }
 *       503:
 *         description: The API is up, Postgres isn't.
 *         content:
 *           application/json:
 *             schema: { $ref: "#/components/schemas/Health" }
 *             example: { status: degraded, database: down, uptimeSeconds: 12, serverNow: "2026-11-14T12:00:00.000Z" }
 */
healthRouter.get("/health", async (_req, res) => {
  let database = "up";
  try {
    await sequelize.authenticate({ logging: false });
  } catch {
    database = "down";
  }
  res.status(database === "up" ? 200 : 503).json({
    status: database === "up" ? "ok" : "degraded",
    database,
    uptimeSeconds: Math.round(process.uptime()),
    serverNow: new Date().toISOString(),
  });
});

module.exports = { healthRouter };
