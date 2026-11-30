// One place for log output, so a structured logger (pino) can replace it later.
const { inspect } = require("node:util");

const { env } = require("../config/env");

const REDACTED = "[redacted]";

// Secrets come from .env, and only env.js reads it, so the values to hide are read from there.
// Shorter values (a local default such as "my_store") would also match ordinary words.
const MIN_SECRET_LENGTH = 12;

function secretValues() {
  return [
    env.auth.jwtSecret,
    env.db.password,
    env.email.mailjet.apiKey,
    env.email.mailjet.secretKey,
    env.seed.adminPassword,
    env.seed.staffPassword,
    env.seed.customerPassword,
  ].filter((value) => typeof value === "string" && value.length >= MIN_SECRET_LENGTH);
}

// The shapes a secret takes once it's inside an HTTP client's error, which a logged error object
// can carry: an Authorization header (Mailjet's is Basic base64(key:secret), so the raw values
// above don't match it), a session JWT, and a password in a connection URL.
const SECRET_SHAPES = [
  [/\b(Basic|Bearer)\s+[A-Za-z0-9+/=._~-]{8,}/g, `$1 ${REDACTED}`],
  [/\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/g, REDACTED],
  [/(\/\/[^\s:/@]*:)[^\s@/]+@/g, `$1${REDACTED}@`],
];

function redact(text) {
  let out = text;
  for (const value of secretValues()) out = out.split(value).join(REDACTED);
  for (const [pattern, replacement] of SECRET_SHAPES) out = out.replace(pattern, replacement);
  return out;
}

function format(meta) {
  return typeof meta === "string" ? meta : inspect(meta, { depth: 4 });
}

// The console method is looked up on each call, so a test can stub it.
const write = (method, level) => (message, meta) => {
  const line = `${new Date().toISOString()} ${level} ${message}`;
  console[method](redact(meta === undefined ? line : `${line} ${format(meta)}`));
};

function createLogger() {
  return {
    info: write("log", "info"),
    warn: write("warn", "warn"),
    error: write("error", "error"),
  };
}

const logger = createLogger();

module.exports = { logger, createLogger, redact };
