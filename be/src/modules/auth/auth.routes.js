// /api/v1/auth. Order inside a route: requireAuth, limiter, validate, handler.
const { Router } = require("express");

const { noStore } = require("../../middleware/no-store");
const {
  changePasswordLimiter,
  emailChangeLimiter,
  forgotLimiter,
  loginLimiter,
  reauthLimiter,
  refreshLimiter,
  registerLimiter,
  tokenLimiter,
  verifyResendLimiter,
} = require("../../middleware/rate-limit");
const { requireAuth } = require("../../middleware/require-auth");
const { validate } = require("../../middleware/validate");

const controller = require("./auth.controller");
const rules = require("./auth.validators");

const authRouter = Router();

authRouter.use(noStore);

// Stage A
authRouter.post("/register", registerLimiter, validate(rules.registerRules), controller.register);
authRouter.post("/login", loginLimiter, validate(rules.loginRules), controller.login);
authRouter.post("/refresh", refreshLimiter, controller.refresh);
authRouter.post("/logout", controller.logout);
authRouter.get("/me", requireAuth, controller.me);
authRouter.put(
  "/password",
  requireAuth,
  changePasswordLimiter,
  validate(rules.changePasswordRules),
  controller.changePassword,
);
authRouter.delete("/account", requireAuth, reauthLimiter, validate(rules.deleteAccountRules), controller.deleteAccount);

// Stage B
authRouter.post("/email/verify", tokenLimiter, validate(rules.tokenRules), controller.verifyEmail);
authRouter.post("/email/verify/resend", requireAuth, verifyResendLimiter, controller.resendVerification);
authRouter.post("/password/forgot", forgotLimiter, validate(rules.forgotPasswordRules), controller.forgotPassword);
authRouter.post("/password/reset", tokenLimiter, validate(rules.resetPasswordRules), controller.resetPassword);
authRouter.post("/email/change", requireAuth, emailChangeLimiter, validate(rules.changeEmailRules), controller.changeEmail);
authRouter.post("/email/change/confirm", tokenLimiter, validate(rules.tokenRules), controller.confirmEmailChange);

module.exports = { authRouter };
