// The job registry (CRON_DFA 4.2). A job is { name, run }; its schedule is in config/cron.js.
// release-expired-reservations, flush-email-outbox and auth-cleanup join it later.
const pickTopItem = require("./pick-top-item.job");

const jobs = [pickTopItem];

const findJob = (name) => jobs.find((job) => job.name === name) ?? null;

module.exports = { jobs, findJob };
