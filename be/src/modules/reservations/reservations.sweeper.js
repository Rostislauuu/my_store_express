// Releases expired holds every minute from the API process, until the M7 worker's
// release-expired-reservations job takes over (then RESERVATION_SWEEP_MS=0 here).
// Correctness never depends on it: "Buy" checks expires_at itself.
const { ConnectionError } = require("sequelize");

const { cartConfig } = require("../../config/cart");
const { logger } = require("../../shared/logger");

const { releaseExpired } = require("./reservations.service");

let timer = null;
// Stops this process from overlapping itself. SKIP LOCKED handles other processes.
let running = false;
// While Postgres is down every run fails the same way, so that's logged once.
let databaseDown = false;

async function sweep() {
  if (running) return;
  running = true;
  try {
    const released = await releaseExpired();
    if (released > 0) logger.info(`reservations sweep: released ${released} expired hold(s)`);
    if (databaseDown) logger.info("reservations sweep: database reachable again");
    databaseDown = false;
  } catch (error) {
    if (error instanceof ConnectionError) {
      const reason = error.message || error.parent?.code || error.name;
      if (!databaseDown) logger.warn(`reservations sweep paused: database unavailable (${reason})`);
      databaseDown = true;
    } else {
      logger.error("reservations sweep failed", error);
    }
  } finally {
    running = false;
  }
}

function startSweeper() {
  if (cartConfig.sweepMs <= 0 || timer) return;
  timer = setInterval(sweep, cartConfig.sweepMs);
  timer.unref();
}

function stopSweeper() {
  clearInterval(timer);
  timer = null;
}

module.exports = { startSweeper, stopSweeper, sweep };
