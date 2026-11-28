// The worker process (CRON_DFA 4.2): runs the scheduled jobs, next to the API, never inside it.
// It has no HTTP port. `npm run dev` starts it with be and fe; compose has a worker service.
const { assertCronConfig, cronConfig } = require("./config/cron");
const { env } = require("./config/env");

// Refuse to start with a bad schedule or time zone, naming the variable.
assertCronConfig();

const { jobs } = require("./jobs");
const { startScheduler, stopScheduler } = require("./jobs/scheduler");
const { sequelize } = require("./models");
const { logger } = require("./shared/logger");
const { closeRedis, getRedis } = require("./shared/redis");

async function reportDatabase() {
  try {
    await sequelize.authenticate();
    logger.info(`worker: Postgres reachable at ${env.db.host}:${env.db.port}`);
  } catch (error) {
    logger.warn(
      `worker: Postgres isn't reachable at ${env.db.host}:${env.db.port} (${error.message || error.parent?.code || error.name}). ` +
        "Runs are skipped until it's up.",
    );
  }
}

function start() {
  reportDatabase();
  // pick-top-item invalidates the catalog cache (REDIS_DFA), so the worker connects too.
  if (env.cache.enabled) getRedis();

  const cronJobs = cronConfig.enabled ? startScheduler(jobs, cronConfig) : [];
  if (!cronConfig.enabled) logger.info("worker: CRON_ENABLED=false, nothing scheduled (npm run job still works)");

  // Docker sends SIGTERM on stop: no new ticks, let runs in progress finish, then exit.
  // A second signal, or the timeout, exits at once.
  let stopping = false;
  async function shutdown(signal) {
    if (stopping) {
      logger.warn(`worker: ${signal} again, exiting now`);
      process.exit(1);
    }
    stopping = true;
    logger.info(`worker: ${signal} received, waiting for running jobs`);
    let code = 0;
    try {
      await stopScheduler(cronJobs, { timeoutMs: cronConfig.stopTimeoutMs });
    } catch (error) {
      logger.error(`worker: ${error.message}, exiting anyway`);
      code = 1;
    }
    await Promise.all([sequelize.close(), closeRedis()]);
    process.exit(code);
  }

  process.on("SIGTERM", () => shutdown("SIGTERM"));
  process.on("SIGINT", () => shutdown("SIGINT"));
}

start();
