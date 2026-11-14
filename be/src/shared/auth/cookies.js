// Session cookie names, paths and lifetimes in one place (AUTH_DFA section 7).
const { authConfig } = require("../../config/auth");
const { env } = require("../../config/env");

const { access, refresh } = authConfig.cookies;
const DAY_MS = 24 * 60 * 60 * 1000;

// Strict: the browser sends these only on requests started by our own site.
// fe on :3000 and the API on :8000 are the same site (ports don't count), so fe's
// calls still carry them; a link or form on another site never does. Lax would
// also send them on top-level GET navigations from other sites, which a JSON API
// never needs. (M7's EJS dashboard opened from an email link would need Lax.)
const baseOptions = () => ({
  httpOnly: true,
  sameSite: "strict",
  secure: env.auth.cookieSecure,
});

function setAccessCookie(res, accessToken) {
  res.cookie(access.name, accessToken, {
    ...baseOptions(),
    path: access.path,
    maxAge: authConfig.accessTokenTtlSeconds * 1000,
  });
}

function setSessionCookies(res, { accessToken, refreshToken }) {
  setAccessCookie(res, accessToken);
  res.cookie(refresh.name, refreshToken, {
    ...baseOptions(),
    path: refresh.path,
    maxAge: authConfig.refreshTokenTtlDays * DAY_MS,
  });
}

function clearSessionCookies(res) {
  res.clearCookie(access.name, { ...baseOptions(), path: access.path });
  res.clearCookie(refresh.name, { ...baseOptions(), path: refresh.path });
}

const readAccessCookie = (req) => req.cookies?.[access.name];
const readRefreshCookie = (req) => req.cookies?.[refresh.name];

module.exports = {
  setAccessCookie,
  setSessionCookies,
  clearSessionCookies,
  readAccessCookie,
  readRefreshCookie,
};
