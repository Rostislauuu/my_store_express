// Refresh tokens and one-time email tokens: 32 random bytes, sent once,
// stored only as SHA-256 so a database leak can't be replayed.
const crypto = require("node:crypto");

// base64url of 32 bytes is always 43 characters.
const TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;

const hashToken = (token) => crypto.createHash("sha256").update(token).digest("hex");

function createToken() {
  const token = crypto.randomBytes(32).toString("base64url");
  return { token, hash: hashToken(token) };
}

const isWellFormedToken = (value) => typeof value === "string" && TOKEN_PATTERN.test(value);

module.exports = { createToken, hashToken, isWellFormedToken };
