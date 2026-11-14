const { authConfig } = require("../config/auth");
const { env } = require("../config/env");
const { AppError } = require("../shared/app-error");

// CSRF layer: a state-changing request must come from one of our own origins.
// Browsers send Origin on every cross-site POST, PUT, PATCH and DELETE; Referer is the
// fallback for the rare browser or privacy setting that drops Origin.
//
// A request with neither passes only if it carries no session cookie. That covers
// curl, server-to-server calls and webhooks, which can't act as a user anyway.
// A browser request that carries our cookies but hides where it came from is refused.
const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);
const SESSION_COOKIES = [authConfig.cookies.access.name, authConfig.cookies.refresh.name];

function originOf(referer) {
  try {
    return new URL(referer).origin;
  } catch {
    return null;
  }
}

const refused = () => new AppError(403, "ORIGIN_NOT_ALLOWED", "Requests from this origin aren't allowed.");

function requireTrustedOrigin(req, _res, next) {
  if (SAFE_METHODS.has(req.method)) {
    next();
    return;
  }

  const origin = req.get("origin") ?? originOf(req.get("referer"));
  if (origin) {
    if (!env.corsOrigins.includes(origin)) throw refused();
    next();
    return;
  }

  const hasSessionCookie = SESSION_COOKIES.some((name) => req.cookies?.[name]);
  if (hasSessionCookie) throw refused();
  next();
}

module.exports = { requireTrustedOrigin };
