const { env } = require("../config/env");
const { AppError, unauthenticated } = require("../shared/app-error");

// Goes after requireAuth. Off until REQUIRE_VERIFIED_EMAIL=true; the cart DFA
// applies it to POST /cart/checkout.
function requireVerifiedEmail(req, _res, next) {
  if (!req.user) throw unauthenticated();
  if (env.auth.requireVerifiedEmail && !req.user.emailVerifiedAt) {
    throw new AppError(403, "EMAIL_NOT_VERIFIED", "Verify your email to continue.");
  }
  next();
}

module.exports = { requireVerifiedEmail };
