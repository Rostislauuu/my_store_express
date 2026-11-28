// `npm run job -w be -- <name>` (CRON_DFA 3.5, CRON-4): one run, trigger "manual", through the
// same runner as the schedule, so it takes the lock and writes job_runs too.
const { jobs, findJob } = require(".");
const { runJob } = require("./runner");

/** @returns {Promise<number>} the exit code: 0 succeeded, 1 failed or skipped, 2 unknown job */
async function runJobCommand(name, { print = console.log } = {}) {
  const job = findJob(name);
  if (!job) {
    print(`Unknown job "${name ?? ""}". Jobs: ${jobs.map((known) => known.name).join(", ")}`);
    return 2;
  }
  const row = await runJob(job, { trigger: "manual" });
  print(JSON.stringify(row, null, 2));
  return row.status === "succeeded" ? 0 : 1;
}

module.exports = { runJobCommand };
