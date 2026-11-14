// One rule list per endpoint (AUTH_DFA section 7), built only from middleware/fields.js
// so every field gets the shared type, Unicode and character checks. Messages match
// fe's Yup copy, so a server error reads the same as the client-side one.
const {
  bodyEmail,
  bodyPassword,
  bodyText,
  bodyToken,
} = require("../../middleware/fields");

const bodyEmailOf = (req) => req.body?.email;

const registerRules = [
  bodyText("name", { label: "your name", max: 80 }),
  bodyEmail("email", { deliverable: true }),
  bodyPassword("password", { kind: "new", message: "Enter a password", emailOf: bodyEmailOf }),
];

const loginRules = [bodyEmail("email"), bodyPassword("password")];

const changePasswordRules = [
  bodyPassword("currentPassword", { message: "Enter your current password" }),
  bodyPassword("newPassword", {
    kind: "new",
    message: "Enter a password",
    emailOf: (req) => req.user.email,
    differentFrom: "currentPassword",
  }),
];

const deleteAccountRules = [bodyPassword("password", { message: "Enter your password to confirm" })];

const forgotPasswordRules = [bodyEmail("email")];

// "Not your email" for reset is checked in the service, once the token says whose account it is.
const resetPasswordRules = [bodyToken(), bodyPassword("newPassword", { kind: "new", message: "Enter a password" })];

const tokenRules = [bodyToken()];

const changeEmailRules = [
  bodyEmail("newEmail", { deliverable: true }),
  bodyPassword("password", { message: "Enter your password to confirm" }),
];

module.exports = {
  registerRules,
  loginRules,
  changePasswordRules,
  deleteAccountRules,
  forgotPasswordRules,
  resetPasswordRules,
  tokenRules,
  changeEmailRules,
};
