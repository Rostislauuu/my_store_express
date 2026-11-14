// IP and user agent for sessions and audit events, trimmed to the column sizes.
function requestMeta(req) {
  if (!req) return { ip: null, userAgent: null };
  const userAgent = req.get?.("user-agent");
  return {
    ip: req.ip ?? null,
    userAgent: userAgent ? userAgent.slice(0, 512) : null,
  };
}

module.exports = { requestMeta };
