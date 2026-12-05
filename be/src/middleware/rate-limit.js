const { ipKeyGenerator, rateLimit } = require("express-rate-limit");

const { authConfig } = require("../config/auth");
const { cartConfig } = require("../config/cart");
const { catalogConfig } = require("../config/catalog");
const { AppError } = require("../shared/app-error");
const { normalizeEmail } = require("../shared/auth/normalize-email");

// In-memory store: limits are per process. They stay out of Redis (REDIS_DFA): the cache's
// Redis evicts least recently used keys, which would reset someone's login attempts. Shared
// limits for several API replicas need a second Redis with noeviction, and rate-limit-redis.

const byIp = (req) => ipKeyGenerator(req.ip ?? "unknown");
const byUser = (req) => `user:${req.user.id}`;
const byIpAndEmail = (req) => `${byIp(req)}:${normalizeEmail(String(req.body?.email ?? ""))}`;

function createLimiter(name, { keyGenerator = byIp, failuresOnly = false, limits = authConfig.rateLimits[name] } = {}) {
  const { windowMs, limit } = limits;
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
const loginIpLimiter = createLimiter("loginIp", { failuresOnly: true });
const refreshLimiter = createLimiter("refresh");
const changePasswordLimiter = createLimiter("changePassword", { keyGenerator: byUser, failuresOnly: true });
const reauthLimiter = createLimiter("reauth", { keyGenerator: byUser, failuresOnly: true });

// Stage B
const forgotLimiter = createLimiter("forgot", { keyGenerator: byIpAndEmail });
const forgotIpLimiter = createLimiter("forgotIp");
const tokenLimiter = createLimiter("token");
const verifyResendLimiter = createLimiter("verifyResend", { keyGenerator: byUser });
const emailChangeLimiter = createLimiter("emailChange", { keyGenerator: byUser });

// Cart (CART_DFA). Goes after requireAuth.
const checkoutLimiter = createLimiter("checkout", { keyGenerator: byUser, limits: cartConfig.checkoutRateLimit });

// Catalog (ITEMS_DFA). Creating an item buffers pictures and runs sharp. Goes after requireRole.
const catalogWriteLimiter = createLimiter("catalogWrite", { keyGenerator: byUser, limits: catalogConfig.createRateLimit });

module.exports = {
  checkoutLimiter,
  catalogWriteLimiter,
  registerLimiter,
  loginLimiter,
  loginIpLimiter,
  refreshLimiter,
  changePasswordLimiter,
  reauthLimiter,
  forgotLimiter,
  forgotIpLimiter,
  tokenLimiter,
  verifyResendLimiter,
  emailChangeLimiter,
};
