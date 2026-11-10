const cors = require("cors");
const express = require("express");

const { env } = require("./config/env");

// Builds the app without listening, so tests can drive it with Supertest.
function createApp() {
  const app = express();

  app.disable("x-powered-by");

  // The front end calls cross-origin and sends the session cookie,
  // so the origin must be explicit (a wildcard can't carry credentials).
  app.use(cors({ origin: env.corsOrigins, credentials: true }));
  app.use(express.json({ limit: "100kb" }));

  app.get("/health", (_req, res) => {
    res.json({
      status: "ok",
      uptimeSeconds: Math.round(process.uptime()),
      serverNow: new Date().toISOString(),
    });
  });

  app.use((req, res) => {
    res.status(404).json({
      error: { code: "NOT_FOUND", message: `No route for ${req.method} ${req.path}` },
    });
  });

  return app;
}

module.exports = { createApp };
