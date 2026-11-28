const { env } = require("../../config/env");
const { formatCents } = require("../../shared/money");

const { getDashboard } = require("./dashboard.service");

const REFRESH_SECONDS = 15;

const time = new Intl.DateTimeFormat("en-GB", {
  timeZone: env.cron.timeZone,
  dateStyle: "medium",
  timeStyle: "medium",
});

// Formatting for the template, so the view has no logic beyond loops and conditions.
const helpers = {
  money: formatCents,
  time: (value) => (value ? time.format(new Date(value)) : "never"),
  percent: (ratio) => (ratio === null ? "no requests yet" : `${(ratio * 100).toFixed(1)}%`),
  ms: (value) => (value === null || value === undefined ? "–" : `${value} ms`),
};

async function show(req, res) {
  const data = await getDashboard();
  res.render("dashboard", {
    ...data,
    ...helpers,
    user: req.user,
    timeZone: env.cron.timeZone,
    generatedAt: new Date(),
    refreshSeconds: REFRESH_SECONDS,
  });
}

// A browser opening the page gets a page, not the API's JSON error. 401: no session, or an
// expired one (fe refreshes it on its next request). 403: signed in without the staff role.
function denied(error, _req, res, next) {
  if (error.status !== 401 && error.status !== 403) {
    next(error);
    return;
  }
  res.status(error.status).render("dashboard-denied", {
    signedIn: error.status === 403,
    signInUrl: `${env.feUrl}/login`,
    storeUrl: env.feUrl,
  });
}

module.exports = { show, denied };
