// The worker's schedules (CRON_DFA 1.3, CRON-3). One environment variable per job, read by
// env.js; checked here when the worker starts, so a typo stops it with the variable named.
const { validateCronExpression } = require("cron");

const { env } = require("./env");

const cronConfig = {
  enabled: env.cron.enabled,
  timeZone: env.cron.timeZone,
  // Job name → [cron expression, the variable that sets it].
  schedules: {
    "pick-top-item": [env.cron.pickTopItem, "CRON_PICK_TOP_ITEM"],
  },
  // How long SIGTERM waits for runs in progress before the worker exits anyway.
  stopTimeoutMs: 25_000,
};

function isTimeZone(name) {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: name });
    return true;
  } catch {
    return false;
  }
}

/** The problems with a schedule, or [] when it's usable. Six fields: seconds come first. */
function scheduleProblems(expression, variable) {
  const fields = expression.trim().split(/\s+/);
  if (fields.length !== 6) {
    return [`${variable}="${expression}" needs six fields, seconds first (e.g. "0 0 0 * * *" for midnight).`];
  }
  const { valid, error } = validateCronExpression(expression);
  return valid ? [] : [`${variable}="${expression}" isn't a valid cron expression (${error?.message ?? "invalid"}).`];
}

/** Throws one error listing every problem, before any job is scheduled. */
function assertCronConfig(config = cronConfig) {
  const problems = [];
  if (!isTimeZone(config.timeZone)) {
    problems.push(`STORE_TIMEZONE="${config.timeZone}" isn't an IANA time zone (e.g. Europe/Kyiv).`);
  }
  for (const [expression, variable] of Object.values(config.schedules)) {
    problems.push(...scheduleProblems(expression, variable));
  }
  if (problems.length > 0) throw new Error(`Invalid worker configuration:\n- ${problems.join("\n- ")}`);
}

module.exports = { cronConfig, assertCronConfig };
