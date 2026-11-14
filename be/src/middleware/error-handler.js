const { ConnectionError } = require("sequelize");

const { AppError } = require("../shared/app-error");
const { logger } = require("../shared/logger");

// The single error handler (EXP-4). Express 5 forwards rejected promises from
// async handlers here, so routes need no try/catch or async wrapper.
// eslint-disable-next-line no-unused-vars -- Express needs all four arguments.
function errorHandler(err, req, res, _next) {
  if (res.headersSent) {
    logger.error(`Error after headers were sent id=${req.id}`, err);
    res.end();
    return;
  }

  if (err instanceof AppError) {
    res.status(err.status).json({ error: { code: err.code, message: err.message, ...err.extra } });
    return;
  }

  // Postgres is down or unreachable (for example, Docker isn't started yet).
  if (err instanceof ConnectionError) {
    logger.warn(`Database unavailable id=${req.id}: ${err.message || err.parent?.code || err.name}`);
    res.status(503).json({
      error: { code: "SERVICE_UNAVAILABLE", message: "The service is temporarily unavailable. Try again shortly." },
    });
    return;
  }

  // A model validator caught something the route's validators missed.
  if (err.name === "SequelizeValidationError") {
    const fields = err.errors.map((item) => ({ field: item.path, message: item.message }));
    res.status(400).json({ error: { code: "VALIDATION_FAILED", message: "Some fields are invalid.", fields } });
    return;
  }

  // Thrown by express.json().
  if (err.type === "entity.parse.failed") {
    res.status(400).json({ error: { code: "INVALID_JSON", message: "The request body isn't valid JSON." } });
    return;
  }
  if (err.type === "entity.too.large") {
    res.status(413).json({ error: { code: "PAYLOAD_TOO_LARGE", message: "The request body is too large." } });
    return;
  }

  logger.error(`Unhandled error id=${req.id} ${req.method} ${req.originalUrl.split("?")[0]}`, err);
  res.status(500).json({
    error: { code: "INTERNAL", message: "Something went wrong on our side.", requestId: req.id },
  });
}

function notFoundHandler(req, res) {
  res.status(404).json({
    error: { code: "NOT_FOUND", message: `No route for ${req.method} ${req.path}` },
  });
}

module.exports = { errorHandler, notFoundHandler };
