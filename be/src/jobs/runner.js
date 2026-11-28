// Runs one job once, the same way for a schedule tick and for `npm run job` (CRON_DFA 3.1):
// a job_runs row, then the job's advisory lock, then the job, then the outcome. Every time
// in the row comes from the database clock (started_at default, clock_timestamp() at the end).
const { QueryTypes } = require("sequelize");

const { sequelize } = require("../models");
const { logger } = require("../shared/logger");

const MAX_ERROR_LENGTH = 2000;

async function insertRun(job, trigger) {
  const [row] = await sequelize.query("INSERT INTO job_runs (job, trigger) VALUES (:job, :trigger) RETURNING id", {
    replacements: { job: job.name, trigger },
    type: QueryTypes.SELECT,
  });
  return row.id;
}

async function finishRun(id, { status, items = null, details = {}, error = null }) {
  const [row] = await sequelize.query(
    `
    UPDATE job_runs
    SET    status = :status, items = :items, details = CAST(:details AS jsonb), error = :error,
           finished_at = clock_timestamp(),
           duration_ms = round(extract(epoch FROM clock_timestamp() - started_at) * 1000)::int
    WHERE  id = :id
    RETURNING id, job, trigger, status, items, details, error, started_at AS "startedAt",
              finished_at AS "finishedAt", duration_ms AS "durationMs"
    `,
    { replacements: { id, status, items, details: JSON.stringify(details), error }, type: QueryTypes.SELECT },
  );
  return { ...row, id: Number(row.id) };
}

/**
 * Takes the job's lock in a transaction that does nothing else, and runs the job while holding
 * it. The job's own queries use other pool connections, so it can commit in steps. Committing
 * (or the session dying) releases the lock. Another process holding it means "skipped".
 */
function runUnderLock(job) {
  return sequelize.transaction(async (transaction) => {
    const [{ locked }] = await sequelize.query("SELECT pg_try_advisory_xact_lock(hashtextextended(:key, 0)) AS locked", {
      replacements: { key: `job:${job.name}` },
      type: QueryTypes.SELECT,
      transaction,
    });
    if (!locked) return { status: "skipped" };
    const result = (await job.run()) ?? {};
    return { status: "succeeded", items: result.items ?? 0, details: result.details ?? {} };
  });
}

/**
 * @param {{ name: string, run: () => Promise<{ items?: number, details?: object }> }} job
 * @param {{ trigger?: "schedule" | "manual" }} options
 * @returns {Promise<object>} the finished job_runs row
 * Throws only when the job_runs row itself can't be written (Postgres down).
 */
async function runJob(job, { trigger = "schedule" } = {}) {
  const id = await insertRun(job, trigger);
  let outcome;
  try {
    outcome = await runUnderLock(job);
  } catch (error) {
    logger.error(`job ${job.name} run=${id} failed`, error);
    outcome = { status: "failed", error: String(error?.message || error).slice(0, MAX_ERROR_LENGTH) };
  }
  const row = await finishRun(id, outcome);
  if (row.status !== "failed") {
    logger.info(`job ${job.name} run=${row.id} ${row.status} items=${row.items ?? "-"} ms=${row.durationMs}`);
  }
  return row;
}

module.exports = { runJob };
