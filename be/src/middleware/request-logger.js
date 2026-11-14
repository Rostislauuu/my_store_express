const { logger } = require("../shared/logger");

// One line per request, written when the response finishes. Logs the path without
// the query string, and never headers or bodies, so cookies, passwords and
// tokens can't reach the log.
const QUIET_PATHS = new Set(["/health"]);

function requestLogger(req, res, next) {
  const startedAt = process.hrtime.bigint();
  res.on("finish", () => {
    if (QUIET_PATHS.has(req.path) && res.statusCode < 400) return;
    const ms = Number(process.hrtime.bigint() - startedAt) / 1e6;
    const path = req.originalUrl.split("?")[0];
    logger.info(`${req.method} ${path} ${res.statusCode} ${ms.toFixed(1)}ms id=${req.id}`);
  });
  next();
}

module.exports = { requestLogger };
