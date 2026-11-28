const path = require("node:path");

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
const { createDocsRouter } = require("../modules/docs");
const { dashboardRouter } = require("../modules/dashboard");
const { healthRouter } = require("../modules/health");

const { apiRouter } = require("./routes");

// Builds the app without listening, so tests can drive it with Supertest.
// The order below is the request's path through the app.
function createApp() {
  const app = express();

  app.disable("x-powered-by");
  if (env.trustProxy > 0) app.set("trust proxy", env.trustProxy);
  // EJS renders the staff dashboard (EXP-9), the only HTML page be serves itself.
  app.set("view engine", "ejs");
  app.set("views", path.resolve(__dirname, "../../views"));

  app.use(requestId);
  app.use(requestLogger);
  app.use(helmet());
  // The front end calls cross-origin and sends the session cookie,
  // so the origin must be explicit (a wildcard can't carry credentials).
  app.use(cors({ origin: env.corsOrigins, credentials: true }));

  // Product pictures (EXP-8, ITEMS_DFA). Read-only, so it sits before the CSRF checks.
  // File names are UUIDs whose content never changes, hence the year-long immutable cache.
  // same-site instead of Helmet's same-origin, so fe on its own origin can show them.
  app.use(
    "/uploads",
    express.static(env.uploads.dir, {
      index: false,
      immutable: true,
      maxAge: "1y",
      setHeaders: (res) => res.setHeader("Cross-Origin-Resource-Policy", "same-site"),
    }),
  );

  // M8: provider webhooks go here, with express.raw(), before the CSRF checks below
  // and before express.json() parses the body (the signature is over the raw bytes).

  // CSRF, three layers: JSON-only bodies, a trusted Origin, and SameSite=Strict
  // cookies (shared/auth/cookies.js).
  app.use(requireJsonBody);
  app.use(express.json({ limit: "100kb" }));
  app.use(cookieParser());
  app.use(requireTrustedOrigin);

  app.use(healthRouter);
  app.use("/staff/dashboard", dashboardRouter);
  if (env.apiDocs) app.use(createDocsRouter());
  app.use("/api/v1", apiRouter);

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}

module.exports = { createApp };
