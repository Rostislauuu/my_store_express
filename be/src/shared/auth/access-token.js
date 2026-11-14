// Short-lived access JWT: { sub, sid, ver }. ver is users.token_version, so
// bumping it revokes every access token at once.
const jwt = require("jsonwebtoken");

const { authConfig } = require("../../config/auth");
const { env } = require("../../config/env");

const { algorithm, issuer, audience } = authConfig.jwt;

function signAccessToken(user, sessionId) {
  return jwt.sign({ sid: sessionId, ver: user.tokenVersion }, env.auth.jwtSecret, {
    algorithm,
    issuer,
    audience,
    subject: String(user.id),
    expiresIn: authConfig.accessTokenTtlSeconds,
  });
}

// Throws on a bad signature, wrong iss or aud, expiry, or any other algorithm (including "none").
// ignoreExpiration is only for logout, which needs the session id of an expired token.
function verifyAccessToken(token, { ignoreExpiration = false } = {}) {
  return jwt.verify(token, env.auth.jwtSecret, {
    algorithms: [algorithm],
    issuer,
    audience,
    ignoreExpiration,
  });
}

module.exports = { signAccessToken, verifyAccessToken };
