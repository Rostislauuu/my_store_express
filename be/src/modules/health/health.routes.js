// GET /health: public, outside /api/v1, used by the compose healthcheck and monitoring.
const { Router } = require("express");

const { sequelize } = require("../../models");

const healthRouter = Router();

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
