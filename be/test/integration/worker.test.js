// [CRON-1] [CRON-4] [CRON-5] [CRON-6] The worker's runner, scheduler and CLI (CRON_DFA 3.1,
// 3.4, 3.5). Real Postgres for the advisory locks and job_runs; real time for the scheduler,
// with schedules of one second.
const { ConnectionError, QueryTypes } = require("sequelize");

const { runJobCommand } = require("../../src/jobs/cli");
const { runJob } = require("../../src/jobs/runner");
const { startScheduler, stopScheduler, tick } = require("../../src/jobs/scheduler");
const { JobRun, sequelize } = require("../../src/models");
const { logger } = require("../../src/shared/logger");
const { createProduct } = require("../factories");
const { resetDatabase } = require("../helpers/db");

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const slowJob = (name, ms, items = 1) => ({ name, run: async () => (await sleep(ms), { items }) });
const runsOf = (job) => JobRun.findAll({ where: { job }, order: [["id", "ASC"]] });
const holdLock = (name, fn) =>
  sequelize.transaction(async (transaction) => {
    await sequelize.query("SELECT pg_advisory_xact_lock(hashtextextended(:key, 0))", {
      replacements: { key: `job:${name}` },
      type: QueryTypes.SELECT,
      transaction,
    });
    return fn();
  });

describe("Worker [CRON-1]", () => {
  beforeEach(async () => {
    await resetDatabase();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe("runJob [CRON-5]", () => {
    it("records a run: running, then succeeded with items, details, and times from the database", async () => {
      const job = { name: "demo", run: async () => (await sleep(50), { items: 3, details: { note: "ok" } }) };

      const row = await runJob(job, { trigger: "manual" });

      expect(row).to.include({ job: "demo", trigger: "manual", status: "succeeded", items: 3, error: null });
      expect(row.details).to.deep.equal({ note: "ok" });
      expect(row.durationMs).to.be.at.least(50);
      expect(row.finishedAt.getTime()).to.be.at.least(row.startedAt.getTime() + 50);
      const [stored] = await runsOf("demo");
      expect(stored.status).to.equal("succeeded");
    });

    it("records a failure with the message only, cut to 2,000 characters, and doesn't throw", async () => {
      const job = { name: "broken", run: async () => { throw new Error("x".repeat(3000)); } };
      vi.spyOn(logger, "error").mockImplementation(() => {});

      const row = await runJob(job);

      expect(row).to.include({ status: "failed", trigger: "schedule", items: null });
      expect(row.error).to.have.length(2000);
      expect(logger.error).toHaveBeenCalledOnce();
    });

    it("treats a job that returns nothing as 0 items", async () => {
      const row = await runJob({ name: "quiet", run: async () => undefined });

      expect(row).to.include({ status: "succeeded", items: 0 });
    });

    it("two runs of one job at once: one succeeds, the other is skipped [CRON-6]", async () => {
      const job = slowJob("contended", 300);

      const rows = await Promise.all([runJob(job), runJob(job)]);

      expect(rows.map((row) => row.status).sort()).to.deep.equal(["skipped", "succeeded"]);
      expect(rows.find((row) => row.status === "skipped").items).to.equal(null);
    });

    it("a lock held by another process (session) skips the run; different jobs don't block each other", async () => {
      const rows = await holdLock("pick-top-item", () =>
        Promise.all([runJob({ name: "pick-top-item", run: async () => ({ items: 1 }) }), runJob(slowJob("other", 10))]),
      );

      expect(rows.map((row) => row.status)).to.deep.equal(["skipped", "succeeded"]);
    });

    it("throws when even job_runs can't be written (Postgres down)", async () => {
      vi.spyOn(sequelize, "query").mockRejectedValue(new ConnectionError(new Error("connect ECONNREFUSED")));

      await expect(runJob(slowJob("down", 0))).rejects.toBeInstanceOf(ConnectionError);
    });
  });

  describe("tick: a scheduled run never throws [CRON-5]", () => {
    it("logs a database outage once, and again when it's back", async () => {
      const warn = vi.spyOn(logger, "warn").mockImplementation(() => {});
      const info = vi.spyOn(logger, "info").mockImplementation(() => {});
      const query = vi
        .spyOn(sequelize, "query")
        .mockRejectedValue(new ConnectionError(new Error("connect ECONNREFUSED 127.0.0.1:5432")));

      await tick(slowJob("outage", 0));
      await tick(slowJob("outage", 0));
      expect(warn).toHaveBeenCalledOnce();
      expect(warn.mock.calls[0][0]).to.match(/runs paused, database unavailable/);

      query.mockRestore();
      await tick(slowJob("outage", 0));
      expect(info.mock.calls.map(([line]) => line)).to.include("worker: database reachable again");
    });

    it("logs any other error that stops the run being recorded", async () => {
      const error = vi.spyOn(logger, "error").mockImplementation(() => {});
      vi.spyOn(sequelize, "query").mockRejectedValue(new Error("syntax"));

      await tick(slowJob("odd", 0));

      expect(error.mock.calls[0][0]).to.equal("job odd: couldn't record the run");
    });
  });

  describe("scheduler [CRON-1] [CRON-2] [CRON-4]", () => {
    const schedules = (name, cron = "* * * * * *") => ({ [name]: [cron, "CRON_TEST"] });

    it("runs a job on its schedule, in the given zone, and stops cleanly", async () => {
      const cronJobs = startScheduler([slowJob("every-second", 0)], {
        timeZone: "Europe/Kyiv",
        schedules: schedules("every-second"),
      });
      await sleep(2300);
      await stopScheduler(cronJobs, { timeoutMs: 1000 });

      const runs = await runsOf("every-second");
      expect(runs.length).to.be.within(2, 3);
      expect(runs.every((run) => run.status === "succeeded" && run.trigger === "schedule")).to.equal(true);
    });

    it("skips a tick while the last run is still going, so runs never overlap in one process", async () => {
      let running = 0;
      let mostAtOnce = 0;
      const job = {
        name: "slow-every-second",
        run: async () => {
          running += 1;
          mostAtOnce = Math.max(mostAtOnce, running);
          await sleep(1500);
          running -= 1;
          return { items: 1 };
        },
      };
      const cronJobs = startScheduler([job], { timeZone: "UTC", schedules: schedules(job.name) });
      await sleep(3300);
      await stopScheduler(cronJobs, { timeoutMs: 3000 });

      expect(mostAtOnce).to.equal(1);
      // Three ticks or so, but a run takes 1.5 s: two runs at most, none of them skipped by the lock.
      const runs = await runsOf(job.name);
      expect(runs.length).to.be.within(1, 2);
      expect(runs.every((run) => run.status === "succeeded")).to.equal(true);
    });

    it("stopping waits for a run in progress; past the timeout it rejects", async () => {
      const job = slowJob("long", 1200);
      const cronJobs = startScheduler([job], { timeZone: "UTC", schedules: schedules(job.name) });
      // Wait until the first run has started.
      for (let i = 0; i < 40 && (await runsOf(job.name)).length === 0; i += 1) await sleep(50);

      await expect(stopScheduler(cronJobs, { timeoutMs: 50 })).rejects.toThrow("jobs still running after 50 ms");
      await stopScheduler(cronJobs, { timeoutMs: 3000 });

      const runs = await runsOf(job.name);
      expect(runs).to.have.length(1);
      expect(runs[0].status).to.equal("succeeded");
    });
  });

  describe("npm run job (runJobCommand) [CRON-4]", () => {
    it("runs pick-top-item once by hand: exit 0, the row printed, trigger manual", async () => {
      const lamp = await createProduct({ name: "Lamp" });
      const print = vi.fn();

      const code = await runJobCommand("pick-top-item", { print });

      expect(code).to.equal(0);
      const printed = JSON.parse(print.mock.calls[0][0]);
      expect(printed).to.include({ job: "pick-top-item", trigger: "manual", status: "succeeded", items: 1 });
      expect(printed.details.productId).to.equal(Number(lamp.id));
    });

    it("lists the jobs and exits 2 for an unknown name, or none", async () => {
      const print = vi.fn();

      expect(await runJobCommand("nope", { print })).to.equal(2);
      expect(await runJobCommand(undefined, { print })).to.equal(2);
      expect(print.mock.calls[0][0]).to.equal('Unknown job "nope". Jobs: pick-top-item');
      expect(await JobRun.count()).to.equal(0);
    });

    it("exits 1 when the run is skipped (another worker holds the lock) or fails", async () => {
      await createProduct({ name: "Lamp" });
      const print = () => {};

      expect(await holdLock("pick-top-item", () => runJobCommand("pick-top-item", { print }))).to.equal(1);

      vi.spyOn(logger, "error").mockImplementation(() => {});
      vi.spyOn(sequelize, "transaction").mockRejectedValueOnce(new Error("boom"));
      expect(await runJobCommand("pick-top-item", { print })).to.equal(1);

      const statuses = (await runsOf("pick-top-item")).map((run) => [run.status, run.error]);
      expect(statuses).to.deep.equal([
        ["skipped", null],
        ["failed", "boom"],
      ]);
    });
  });
});
