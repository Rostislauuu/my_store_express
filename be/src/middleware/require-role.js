const { forbidden, unauthenticated } = require("../shared/app-error");
const { hasRole } = require("../shared/auth/roles");

// Goes after requireAuth. The role comes from the user row loaded on this request,
// so a role change applies on the user's next request.
function requireRole(minimum) {
  return function checkRole(req, _res, next) {
    if (!req.user) throw unauthenticated();
    if (!hasRole(req.user, minimum)) throw forbidden();
    next();
  };
}

module.exports = { requireRole };
