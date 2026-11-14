const crypto = require("node:crypto");

// Reuses a sane incoming X-Request-Id (from a proxy), otherwise makes one.
// Logs and 500 responses carry it, so a user's report can be matched to a log line.
const SAFE_ID = /^[A-Za-z0-9._-]{1,64}$/;

function requestId(req, res, next) {
  const incoming = req.get("x-request-id");
  req.id = incoming && SAFE_ID.test(incoming) ? incoming : crypto.randomUUID();
  res.set("X-Request-Id", req.id);
  next();
}

module.exports = { requestId };
