const { fieldError } = require("../../shared/app-error");
const { verifyPassword } = require("../../shared/auth/password");

/**
 * Re-authentication for sensitive changes. A wrong password is a 400 on the field,
 * never a 401: the session is fine, and a 401 would make fe refresh and sign out.
 * `user` must be loaded with the withSecrets scope.
 */
async function assertPassword(user, password, { field = "password", code = "PASSWORD_INCORRECT" } = {}) {
  if (!(await verifyPassword(user.passwordHash, password))) {
    throw fieldError(400, code, field, "That password isn't right.");
  }
}

module.exports = { assertPassword };
