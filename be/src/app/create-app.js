const cookieParser = require("cookie-parser");
const cors = require("cors");
const express = require("express");
const helmet = require("helmet");

const { env } = require("../config/env");
const { errorHandler, notFoundHandler } = require("../middleware/error-handler");
const { requestId } = require("../middleware/request-id");
const { requestLogger } = require("../middleware/request-logger");
const { requireJsonBody } = require("../middleware/require-json-body");
const { requireTrustedOrigin } = require("../middleware/require-trusted-origin");
const { healthRouter } = require("../modules/health");

const { apiRouter } = require("./routes");

// Builds the app without listening, so tests can drive it with Supertest.
// The order below is the request's path through the app.
function createApp() {
  const app = express();

  app.disable("x-powered-by");
  if (env.trustProxy > 0) app.set("trust proxy", env.trustProxy);

  app.use(requestId);
  app.use(requestLogger);
  app.use(helmet());
  // The front end calls cross-origin and sends the session cookie,
  // so the origin must be explicit (a wildcard can't carry credentials).
  app.use(cors({ origin: env.corsOrigins, credentials: true }));

  // M8: provider webhooks go here, with express.raw(), before the CSRF checks below
  // and before express.json() parses the body (the signature is over the raw bytes).

  // CSRF, three layers: JSON-only bodies, a trusted Origin, and SameSite=Strict
  // cookies (shared/auth/cookies.js).
  app.use(requireJsonBody);
  app.use(express.json({ limit: "100kb" }));
  app.use(cookieParser());
  app.use(requireTrustedOrigin);

  app.use(healthRouter);
  app.use("/api/v1", apiRouter);

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}

module.exports = { createApp };
