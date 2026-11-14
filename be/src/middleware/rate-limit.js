const { ipKeyGenerator, rateLimit } = require("express-rate-limit");

const { authConfig } = require("../config/auth");
const { AppError } = require("../shared/app-error");
const { normalizeEmail } = require("../shared/auth/normalize-email");

// In-memory store for now: limits are per process. M6 moves them to Redis so they
// hold across replicas.

const byIp = (req) => ipKeyGenerator(req.ip ?? "unknown");
const byUser = (req) => `user:${req.user.id}`;
const byIpAndEmail = (req) => `${byIp(req)}:${normalizeEmail(String(req.body?.email ?? ""))}`;

function createLimiter(name, { keyGenerator = byIp, failuresOnly = false } = {}) {
  const { windowMs, limit } = authConfig.rateLimits[name];
  return rateLimit({
    windowMs,
    limit,
    keyGenerator,
    // Count only responses with status >= 400, so a correct password never uses up attempts.
    skipSuccessfulRequests: failuresOnly,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    // Retry-After is set by the library before this runs.
    handler: (_req, _res, next) => {
      next(new AppError(429, "RATE_LIMITED", "Too many attempts. Try again later."));
    },
  });
}

// Stage A
const registerLimiter = createLimiter("register");
const loginLimiter = createLimiter("login", { keyGenerator: byIpAndEmail, failuresOnly: true });
const refreshLimiter = createLimiter("refresh");
const changePasswordLimiter = createLimiter("changePassword", { keyGenerator: byUser, failuresOnly: true });
const reauthLimiter = createLimiter("reauth", { keyGenerator: byUser, failuresOnly: true });

// Stage B
const forgotLimiter = createLimiter("forgot", { keyGenerator: byIpAndEmail });
const tokenLimiter = createLimiter("token");
const verifyResendLimiter = createLimiter("verifyResend", { keyGenerator: byUser });
const emailChangeLimiter = createLimiter("emailChange", { keyGenerator: byUser });

module.exports = {
  registerLimiter,
  loginLimiter,
  refreshLimiter,
  changePasswordLimiter,
  reauthLimiter,
  forgotLimiter,
  tokenLimiter,
  verifyResendLimiter,
  emailChangeLimiter,
};
