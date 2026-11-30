// Vitest runs this in each test file's process before the file itself (setupFiles in
// vitest.config.mjs), so the environment is set before src/config/env.js reads it.
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const BE_DIR = path.resolve(__dirname, "..");

// The root .env supplies the database credentials. Variables already set win.
try {
  process.loadEnvFile(path.resolve(BE_DIR, "../.env"));
} catch {
  // No .env: rely on the environment.
}

Object.assign(process.env, {
  NODE_ENV: "test",
  // The race suite needs at least as many connections as concurrent calls, or the pool
  // queues them and the race test passes without any real concurrency (guide section 6).
  DB_POOL_MAX: process.env.TEST_DB_POOL_MAX ?? "60",
  DB_LOGGING: "false",
  EMAIL_OUTBOX_POLL_MS: "0",
  RESERVATION_SWEEP_MS: "0",
  REQUIRE_VERIFIED_EMAIL: "false",
  EMAIL_DOMAIN_CHECK: "false",
  // Never the real Mailjet account from .env: tests that send through Mailjet use Nock
  // (MAIL_DFA), and every other test prints emails with the log transport.
  EMAIL_TRANSPORT: "log",
  MAILJET_API_KEY: "test-api-key",
  MAILJET_SECRET_KEY: "test-secret-key",
  MAILJET_SANDBOX: "false",
  MAILJET_TEMPLATE_WELCOME: "",
  MAILJET_TEMPLATE_CART_CHANGED: "",
  // The catalog cache runs in every test, on its own database, flushed with the tables
  // (helpers/db.js), so the dev cache in database 0 is never touched.
  REDIS_URL: process.env.TEST_REDIS_URL ?? "redis://localhost:6379/15",
  CACHE_ENABLED: "true",
  // Pictures from upload tests go to a fresh folder per file, removed afterwards.
  UPLOADS_DIR: fs.mkdtempSync(path.join(os.tmpdir(), "my-store-uploads-")),
});

// Checkout logs every outcome. Quiet unless TEST_LOGS=1.
if (process.env.TEST_LOGS !== "1") {
  const { logger } = require("../src/shared/logger");
  logger.info = () => {};
  logger.warn = () => {};
}

// Registered here, so it runs after every hook of the file that follows.
afterAll(async () => {
  await Promise.all([require("../src/models").sequelize.close(), require("../src/shared/redis").closeRedis()]);
  fs.rmSync(process.env.UPLOADS_DIR, { recursive: true, force: true });
});
