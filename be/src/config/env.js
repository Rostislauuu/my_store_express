// Reads process.env once, so the rest of the app never touches it directly.
// Locally, `npm run dev` loads the root .env. In Docker, compose sets the variables.
// sequelize-cli loads the root .env itself, through be/.sequelizerc.
const path = require("node:path");

const BE_DIR = path.resolve(__dirname, "../..");

function list(value, fallback) {
  return (value ?? fallback)
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
}

function bool(value, fallback) {
  if (value === undefined || value === "") return fallback;
  return ["1", "true", "yes", "on"].includes(value.trim().toLowerCase());
}

function int(value, fallback) {
  if (value === undefined || value === "") return fallback;
  const number = Number(value);
  return Number.isInteger(number) ? number : fallback;
}

function str(value, fallback) {
  return value === undefined || value === "" ? fallback : value;
}

const nodeEnv = str(process.env.NODE_ENV, "development");
const isProduction = nodeEnv === "production";
const isTest = nodeEnv === "test";

const env = {
  nodeEnv,
  isProduction,
  isTest,
  // API_PORT first: tools that start fe and be together (preview runners, some
  // process managers) set a generic PORT meant for the front end. PORT stays as
  // the fallback for hosting platforms that assign one.
  port: int(process.env.API_PORT, int(process.env.PORT, 8000)),
  corsOrigins: list(process.env.CORS_ORIGINS, "http://localhost:3000"),
  // Number of proxies in front of the API. 0 means req.ip is the socket address.
  trustProxy: int(process.env.TRUST_PROXY, 0),
  // Base of every link in an email (verify, reset, confirm change).
  feUrl: str(process.env.FE_URL, "http://localhost:3000").replace(/\/+$/, ""),
  // Swagger UI at /api/docs and the document at /api/openapi.json. Off in production by default.
  apiDocs: bool(process.env.API_DOCS, !isProduction),

  db: {
    host: str(process.env.DB_HOST, "localhost"),
    port: int(process.env.DB_PORT, 5432),
    user: str(process.env.DB_USER, "my_store"),
    password: str(process.env.DB_PASSWORD, "my_store"),
    name: str(process.env.DB_NAME, "my_store"),
    logging: bool(process.env.DB_LOGGING, false),
    poolMax: int(process.env.DB_POOL_MAX, 10),
  },

  redis: {
    // The catalog cache (REDIS_DFA). Tests point it at database 15 (test/setup.js).
    url: str(process.env.REDIS_URL, "redis://localhost:6379"),
    // A slower answer than this and the request reads Postgres instead.
    commandTimeoutMs: int(process.env.REDIS_COMMAND_TIMEOUT_MS, 200),
  },

  cache: {
    // false skips Redis entirely (X-Cache: BYPASS): the "without cache" side of a comparison.
    enabled: bool(process.env.CACHE_ENABLED, true),
    // Every catalog entry expires after this, the backstop for a missed invalidation.
    ttlSeconds: int(process.env.CACHE_TTL_SECONDS, 60),
  },

  auth: {
    // Tests get a fixed secret so they don't depend on .env.
    jwtSecret: str(process.env.JWT_SECRET, isTest ? "test-secret-test-secret-test-secret!" : ""),
    cookieSecure: bool(process.env.COOKIE_SECURE, isProduction),
    // Stage B gate (AUTH_DFA). Off until checkout needs it.
    requireVerifiedEmail: bool(process.env.REQUIRE_VERIFIED_EMAIL, false),
    // DNS check that the email's domain can receive mail. Off in tests so they work offline.
    emailDomainCheck: bool(process.env.EMAIL_DOMAIN_CHECK, !isTest),
  },

  email: {
    // "log" prints each email to the console, "mailjet" sends through Mailjet's Send API
    // (MAIL_DFA). "smtp" arrives with MAIL-5.
    transport: str(process.env.EMAIL_TRANSPORT, "log"),
    from: str(process.env.EMAIL_FROM, "my_store <no-reply@my-store.local>"),
    // How often the API process flushes email_outbox. 0 turns it off (the M7 worker takes over).
    outboxPollMs: int(process.env.EMAIL_OUTBOX_POLL_MS, isTest ? 0 : 5000),
    mailjet: {
      apiKey: str(process.env.MAILJET_API_KEY, ""),
      secretKey: str(process.env.MAILJET_SECRET_KEY, ""),
      // true: Mailjet validates each email and delivers none.
      sandbox: bool(process.env.MAILJET_SANDBOX, false),
      // Template name → Mailjet template id (MAIL-4, MAIL-6). Unset: the app's rendering is sent.
      templates: Object.fromEntries(
        [
          ["welcome", process.env.MAILJET_TEMPLATE_WELCOME],
          ["cart-changed", process.env.MAILJET_TEMPLATE_CART_CHANGED],
        ].filter(([, id]) => id),
      ),
    },
  },

  cart: {
    // How long a checkout holds stock (CART_DFA).
    holdMinutes: int(process.env.RESERVATION_HOLD_MINUTES, 15),
    // How often the API process releases expired holds. 0 turns it off (tests, and the M7 worker).
    sweepMs: int(process.env.RESERVATION_SWEEP_MS, isTest ? 0 : 60_000),
  },

  cron: {
    // The worker schedules nothing when false (tests, or a worker kept for `npm run job`).
    enabled: bool(process.env.CRON_ENABLED, !isTest),
    // Every job runs in this IANA zone (CRON_DFA, decided 2026-11-24).
    timeZone: str(process.env.STORE_TIMEZONE, "Europe/Kyiv"),
    // Six fields, seconds first. Daily at 00:00 store time.
    pickTopItem: str(process.env.CRON_PICK_TOP_ITEM, "0 0 0 * * *"),
  },

  uploads: {
    // Where product pictures are written (ITEMS_DFA). A relative path resolves from be/.
    dir: path.resolve(BE_DIR, str(process.env.UPLOADS_DIR, "uploads")),
    // The public base of those files: absolute, because fe runs on another origin.
    publicUrl: str(process.env.UPLOADS_PUBLIC_URL, "http://localhost:8000/uploads").replace(/\/+$/, ""),
  },

  seed: {
    adminEmail: str(process.env.SEED_ADMIN_EMAIL, "admin@my-store.local"),
    adminPassword: str(process.env.SEED_ADMIN_PASSWORD, ""),
    staffEmail: str(process.env.SEED_STAFF_EMAIL, "staff@my-store.local"),
    staffPassword: str(process.env.SEED_STAFF_PASSWORD, ""),
    customerPassword: str(process.env.SEED_CUSTOMER_PASSWORD, ""),
  },
};

const IMPLEMENTED_EMAIL_TRANSPORTS = ["log", "mailjet"];

// Called by server.js before listening. Kept out of module load so sequelize-cli
// and tests can read the config without a JWT secret.
function assertServerEnv() {
  const problems = [];
  if (Buffer.byteLength(env.auth.jwtSecret) < 32) {
    problems.push("JWT_SECRET must be set and at least 32 bytes long (try `openssl rand -base64 48`).");
  }
  problems.push(...emailEnvProblems());
  if (problems.length > 0) {
    throw new Error(`Invalid environment:\n- ${problems.join("\n- ")}`);
  }
}

// The email part of the checks, also run by `npm run email:test`, which needs no JWT secret.
function emailEnvProblems() {
  const problems = [];
  if (!IMPLEMENTED_EMAIL_TRANSPORTS.includes(env.email.transport)) {
    problems.push(
      `EMAIL_TRANSPORT="${env.email.transport}" isn't available yet. Use one of: ${IMPLEMENTED_EMAIL_TRANSPORTS.join(", ")}.`,
    );
  }
  // The log transport prints every email, one-time sign-in links included, to the log.
  if (env.isProduction && env.email.transport === "log") {
    problems.push("EMAIL_TRANSPORT=log prints password-reset links to the log, so production can't use it.");
  }
  if (env.email.transport === "mailjet") {
    const { apiKey, secretKey, templates } = env.email.mailjet;
    if (!apiKey || !secretKey) {
      problems.push("EMAIL_TRANSPORT=mailjet needs MAILJET_API_KEY and MAILJET_SECRET_KEY (Mailjet → API Key Management).");
    }
    for (const [name, id] of Object.entries(templates)) {
      if (!/^\d+$/.test(id)) problems.push(`The Mailjet template id for "${name}" must be a number, not "${id}".`);
    }
  }
  return problems;
}

module.exports = { env, assertServerEnv, emailEnvProblems };
