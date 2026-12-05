// Auth constants from AUTH_DFA.md. Plain values, so tests can override them.

const MINUTE = 60 * 1000;

const authConfig = {
  accessTokenTtlSeconds: 15 * 60,
  refreshTokenTtlDays: 30,
  sessionAbsoluteTtlDays: 90,
  refreshReuseGraceSeconds: 10,

  // One-time email tokens, by purpose.
  tokenTtlMinutes: {
    email_verify: 24 * 60,
    password_reset: 60,
    email_change: 60,
  },

  jwt: {
    algorithm: "HS256",
    issuer: "my_store",
    audience: "my_store-web",
  },

  cookies: {
    access: { name: "my_store_access", path: "/" },
    refresh: { name: "my_store_refresh", path: "/api/v1/auth" },
  },

  // OWASP Argon2id parameters. Changing them triggers a rehash on next login.
  argon2: { memoryCost: 19456, timeCost: 2, parallelism: 1 },

  // windowMs and limit per limiter in middleware/rate-limit.js.
  rateLimits: {
    login: { windowMs: 15 * MINUTE, limit: 10 },
    // Per IP across every email, so one address can't spray a password over many accounts.
    // Generous enough for an office or a school behind one NAT address.
    loginIp: { windowMs: 15 * MINUTE, limit: 100 },
    register: { windowMs: 60 * MINUTE, limit: 10 },
    refresh: { windowMs: 15 * MINUTE, limit: 300 },
    changePassword: { windowMs: 15 * MINUTE, limit: 5 },
    reauth: { windowMs: 15 * MINUTE, limit: 5 },
    forgot: { windowMs: 60 * MINUTE, limit: 5 },
    // Per IP across every email, so one address can't mail reset links to a list of strangers.
    forgotIp: { windowMs: 60 * MINUTE, limit: 20 },
    token: { windowMs: 15 * MINUTE, limit: 20 },
    verifyResend: { windowMs: 60 * MINUTE, limit: 5 },
    emailChange: { windowMs: 60 * MINUTE, limit: 5 },
  },
};

module.exports = { authConfig };
