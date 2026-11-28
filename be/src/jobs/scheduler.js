// One CronJob per job, in the store's time zone (CRON_DFA 4.2, CRON-1 to CRON-4).
// waitForCompletion: a tick that comes while the last run is still going is skipped in this
// process; the runner's advisory lock covers other processes.
const { CronJob } = require("cron");
const { ConnectionError } = require("sequelize");

const { logger } = require("../shared/logger");

const { runJob } = require("./runner");

// While Postgres is down every tick fails the same way, so that's logged once.
let databaseDown = false;

/** One scheduled run. Never throws: a failure is in job_runs, or in the log when even that's down. */
async function tick(job) {
  try {
    await runJob(job, { trigger: "schedule" });
    if (databaseDown) logger.info("worker: database reachable again");
    databaseDown = false;
  } catch (error) {
    if (error instanceof ConnectionError) {
      const reason = error.message || error.parent?.code || error.name;
      if (!databaseDown) logger.warn(`worker: runs paused, database unavailable (${reason})`);
      databaseDown = true;
    } else {
      logger.error(`job ${job.name}: couldn't record the run`, error);
    }
  }
}

/**
 * @param {object[]} jobs the registry
 * @param {{ timeZone: string, schedules: Record<string, [string, string]> }} config
 * @returns {CronJob[]} started
 */
function startScheduler(jobs, { timeZone, schedules }) {
  return jobs.map((job) => {
    const [cronTime] = schedules[job.name];
    const cronJob = CronJob.from({
      name: job.name,
      cronTime,
      timeZone,
      onTick: () => tick(job),
      waitForCompletion: true,
      start: true,
    });
    logger.info(`job ${job.name}: "${cronTime}" in ${timeZone}, next run ${cronJob.nextDate().toISO()}`);
    return cronJob;
  });
}

/** Stops every schedule, then waits for runs in progress. Rejects after timeoutMs. */
async function stopScheduler(cronJobs, { timeoutMs }) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(`jobs still running after ${timeoutMs} ms`)), timeoutMs);
  });
  try {
    await Promise.race([Promise.all(cronJobs.map((cronJob) => cronJob.stop())), timeout]);
  } finally {
    clearTimeout(timer);
  }
}

module.exports = { startScheduler, stopScheduler, tick };
