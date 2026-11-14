const { User } = require("../models");
const { unauthenticated } = require("../shared/app-error");
const { verifyAccessToken } = require("../shared/auth/access-token");
const { readAccessCookie } = require("../shared/auth/cookies");

// Access cookie → verified JWT → user row (deleted users are excluded by the
// default scope) → token_version check. Sets req.user and req.sessionId.
// Every failure is the same 401, which tells fe to try one refresh.
async function requireAuth(req, _res, next) {
  const token = readAccessCookie(req);
  if (!token) throw unauthenticated();

  let claims;
  try {
    claims = verifyAccessToken(token);
  } catch {
    throw unauthenticated();
  }

  const user = await User.findByPk(claims.sub);
  if (!user || user.tokenVersion !== claims.ver) throw unauthenticated();

  req.user = user;
  req.sessionId = claims.sid;
  next();
}

module.exports = { requireAuth };
