const { assertServerEnv, env } = require("./config/env");

// Refuse to start with a missing JWT secret or an unavailable email transport.
assertServerEnv();

const { createApp } = require("./app");
const { sequelize } = require("./models");
const { startOutboxPoller, stopOutboxPoller } = require("./modules/email");
const { startSweeper, stopSweeper } = require("./modules/reservations");
const { logger } = require("./shared/logger");
const { closeRedis, getRedis } = require("./shared/redis");

// Docker is started by hand, so Postgres may come up after the API. The API starts
// anyway: requests that need the database answer 503 until it's reachable, /health
// says "degraded", and the connection pool picks the database up on its own.
async function reportDatabase() {
  try {
    await sequelize.authenticate();
    logger.info(`Postgres reachable at ${env.db.host}:${env.db.port}`);
  } catch (error) {
    logger.warn(
      `Postgres isn't reachable at ${env.db.host}:${env.db.port} (${error.message || error.parent?.code || error.name}). ` +
        "Start it with `docker compose up -d`; the API connects as soon as it's up.",
    );
  }
}

async function start() {
  reportDatabase();
  // The catalog cache (REDIS_DFA). Optional: until Redis answers, the catalog reads Postgres.
  if (env.cache.enabled) getRedis();

  const server = createApp().listen(env.port, (error) => {
    if (error) {
      logger.error(`Can't listen on port ${env.port}`, error.message);
      process.exit(1);
    }
    logger.info(`be listening on http://localhost:${env.port} (${env.nodeEnv})`);
  });

  // Sends queued email from this process until the M7 worker takes over.
  startOutboxPoller();
  // Releases expired checkout holds every minute, until the M7 worker takes over.
  startSweeper();

  // Docker sends SIGTERM on stop. Finish in-flight requests, then exit.
  function shutdown(signal) {
    logger.info(`${signal} received, closing server`);
    stopOutboxPoller();
    stopSweeper();
    server.close(async () => {
      await Promise.all([sequelize.close(), closeRedis()]);
      process.exit(0);
    });
    setTimeout(() => process.exit(1), 10_000).unref();
  }

  process.on("SIGTERM", () => shutdown("SIGTERM"));
  process.on("SIGINT", () => shutdown("SIGINT"));
}

start();
