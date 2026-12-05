// /api/v1/auth. Order inside a route: requireAuth, limiter, validate, handler.
// Each route has an @openapi block (AUTH_DFA section 7), collected by modules/docs.
const { Router } = require("express");

const { noStore } = require("../../middleware/no-store");
const {
  changePasswordLimiter,
  emailChangeLimiter,
  forgotIpLimiter,
  forgotLimiter,
  loginIpLimiter,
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

/**
 * @openapi
 * /api/v1/auth/register:
 *   post:
 *     tags: [Auth]
 *     summary: Create a customer account and sign in
 *     description: Sets both session cookies and queues the welcome and verification emails.
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [email, name, password]
 *             properties:
 *               email: { $ref: "#/components/schemas/Email" }
 *               name: { type: string, minLength: 1, maxLength: 80, example: Ana }
 *               password: { $ref: "#/components/schemas/NewPassword" }
 *     responses:
 *       201:
 *         description: Account created. Session cookies set.
 *         content:
 *           application/json:
 *             schema: { $ref: "#/components/schemas/UserResponse" }
 *       400: { $ref: "#/components/responses/ValidationFailed" }
 *       409:
 *         description: "EMAIL_TAKEN, on fields[email]."
 *         content:
 *           application/json:
 *             schema: { $ref: "#/components/schemas/Error" }
 *       429: { $ref: "#/components/responses/RateLimited" }
 */
authRouter.post("/register", registerLimiter, validate(rules.registerRules), controller.register);

/**
 * @openapi
 * /api/v1/auth/login:
 *   post:
 *     tags: [Auth]
 *     summary: Sign in with email and password
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [email, password]
 *             properties:
 *               email: { $ref: "#/components/schemas/Email" }
 *               password: { $ref: "#/components/schemas/CurrentPassword" }
 *     responses:
 *       200:
 *         description: Signed in. Session cookies set.
 *         content:
 *           application/json:
 *             schema: { $ref: "#/components/schemas/UserResponse" }
 *       400: { $ref: "#/components/responses/ValidationFailed" }
 *       401:
 *         description: INVALID_CREDENTIALS. The same answer whether the email exists or not.
 *         content:
 *           application/json:
 *             schema: { $ref: "#/components/schemas/Error" }
 *       429: { $ref: "#/components/responses/RateLimited" }
 */
authRouter.post("/login", loginIpLimiter, loginLimiter, validate(rules.loginRules), controller.login);

/**
 * @openapi
 * /api/v1/auth/refresh:
 *   post:
 *     tags: [Auth]
 *     summary: Rotate the refresh token and issue a new access token
 *     description: Reusing an already-rotated refresh token ends every session of that user.
 *     security: [{ refreshCookie: [] }]
 *     responses:
 *       204: { description: New session cookies set. }
 *       401: { $ref: "#/components/responses/Unauthenticated" }
 *       429: { $ref: "#/components/responses/RateLimited" }
 */
authRouter.post("/refresh", refreshLimiter, controller.refresh);

/**
 * @openapi
 * /api/v1/auth/logout:
 *   post:
 *     tags: [Auth]
 *     summary: End this session
 *     description: Always succeeds, with or without a session.
 *     security: [{ accessCookie: [] }, { refreshCookie: [] }, {}]
 *     responses:
 *       204: { description: Session ended and cookies cleared. }
 */
authRouter.post("/logout", controller.logout);

/**
 * @openapi
 * /api/v1/auth/me:
 *   get:
 *     tags: [Auth]
 *     summary: The signed-in user
 *     security: [{ accessCookie: [] }]
 *     responses:
 *       200:
 *         description: The session's user.
 *         content:
 *           application/json:
 *             schema: { $ref: "#/components/schemas/UserResponse" }
 *       401: { $ref: "#/components/responses/Unauthenticated" }
 */
authRouter.get("/me", requireAuth, controller.me);

/**
 * @openapi
 * /api/v1/auth/password:
 *   put:
 *     tags: [Auth]
 *     summary: Change the password
 *     description: Ends every other session and issues a new access cookie for this one.
 *     security: [{ accessCookie: [] }]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [currentPassword, newPassword]
 *             properties:
 *               currentPassword: { $ref: "#/components/schemas/CurrentPassword" }
 *               newPassword: { $ref: "#/components/schemas/NewPassword" }
 *     responses:
 *       200:
 *         description: Password changed.
 *         content:
 *           application/json:
 *             schema: { $ref: "#/components/schemas/UserResponse" }
 *       400:
 *         description: "VALIDATION_FAILED, or CURRENT_PASSWORD_INCORRECT on fields[currentPassword] (the session stays valid)."
 *         content:
 *           application/json:
 *             schema: { $ref: "#/components/schemas/Error" }
 *       401: { $ref: "#/components/responses/Unauthenticated" }
 *       429: { $ref: "#/components/responses/RateLimited" }
 */
authRouter.put(
  "/password",
  requireAuth,
  changePasswordLimiter,
  validate(rules.changePasswordRules),
  controller.changePassword,
);

/**
 * @openapi
 * /api/v1/auth/account:
 *   delete:
 *     tags: [Auth]
 *     summary: Delete the account
 *     description: Anonymizes the user, ends every session and clears the cookies.
 *     security: [{ accessCookie: [] }]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [password]
 *             properties:
 *               password: { $ref: "#/components/schemas/CurrentPassword" }
 *     responses:
 *       204: { description: Account deleted. Cookies cleared. }
 *       400:
 *         description: "VALIDATION_FAILED, or PASSWORD_INCORRECT on fields[password]."
 *         content:
 *           application/json:
 *             schema: { $ref: "#/components/schemas/Error" }
 *       401: { $ref: "#/components/responses/Unauthenticated" }
 *       409:
 *         description: LAST_ADMIN. The store needs at least one admin.
 *         content:
 *           application/json:
 *             schema: { $ref: "#/components/schemas/Error" }
 *       429: { $ref: "#/components/responses/RateLimited" }
 */
authRouter.delete("/account", requireAuth, reauthLimiter, validate(rules.deleteAccountRules), controller.deleteAccount);

// Stage B

/**
 * @openapi
 * /api/v1/auth/email/verify:
 *   post:
 *     tags: ["Auth: email flows"]
 *     summary: Verify the email with the token from the link
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [token]
 *             properties:
 *               token: { $ref: "#/components/schemas/Token" }
 *     responses:
 *       204: { description: Email verified. }
 *       400:
 *         description: "TOKEN_INVALID: missing, expired or already used."
 *         content:
 *           application/json:
 *             schema: { $ref: "#/components/schemas/Error" }
 *       429: { $ref: "#/components/responses/RateLimited" }
 */
authRouter.post("/email/verify", tokenLimiter, validate(rules.tokenRules), controller.verifyEmail);

/**
 * @openapi
 * /api/v1/auth/email/verify/resend:
 *   post:
 *     tags: ["Auth: email flows"]
 *     summary: Send a new verification link
 *     security: [{ accessCookie: [] }]
 *     responses:
 *       202:
 *         description: A new link is queued.
 *         content:
 *           application/json:
 *             schema: { $ref: "#/components/schemas/MessageResponse" }
 *       401: { $ref: "#/components/responses/Unauthenticated" }
 *       409:
 *         description: EMAIL_ALREADY_VERIFIED.
 *         content:
 *           application/json:
 *             schema: { $ref: "#/components/schemas/Error" }
 *       429: { $ref: "#/components/responses/RateLimited" }
 */
authRouter.post("/email/verify/resend", requireAuth, verifyResendLimiter, controller.resendVerification);

/**
 * @openapi
 * /api/v1/auth/password/forgot:
 *   post:
 *     tags: ["Auth: email flows"]
 *     summary: Email a password reset link
 *     description: Answers the same whether or not the account exists, so it can't be used to find accounts.
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [email]
 *             properties:
 *               email: { $ref: "#/components/schemas/Email" }
 *     responses:
 *       202:
 *         description: A link is queued if the account exists.
 *         content:
 *           application/json:
 *             schema: { $ref: "#/components/schemas/MessageResponse" }
 *       400: { $ref: "#/components/responses/ValidationFailed" }
 *       429: { $ref: "#/components/responses/RateLimited" }
 */
authRouter.post("/password/forgot", forgotIpLimiter, forgotLimiter, validate(rules.forgotPasswordRules), controller.forgotPassword);

/**
 * @openapi
 * /api/v1/auth/password/reset:
 *   post:
 *     tags: ["Auth: email flows"]
 *     summary: Set a new password with the token from the link
 *     description: Ends every session of the account.
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [token, newPassword]
 *             properties:
 *               token: { $ref: "#/components/schemas/Token" }
 *               newPassword: { $ref: "#/components/schemas/NewPassword" }
 *     responses:
 *       204: { description: Password reset. }
 *       400:
 *         description: VALIDATION_FAILED or TOKEN_INVALID.
 *         content:
 *           application/json:
 *             schema: { $ref: "#/components/schemas/Error" }
 *       429: { $ref: "#/components/responses/RateLimited" }
 */
authRouter.post("/password/reset", tokenLimiter, validate(rules.resetPasswordRules), controller.resetPassword);

/**
 * @openapi
 * /api/v1/auth/email/change:
 *   post:
 *     tags: ["Auth: email flows"]
 *     summary: Start an email change
 *     description: Sends a confirmation link to the new address. The email changes only when it's confirmed.
 *     security: [{ accessCookie: [] }]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [newEmail, password]
 *             properties:
 *               newEmail: { $ref: "#/components/schemas/Email" }
 *               password: { $ref: "#/components/schemas/CurrentPassword" }
 *     responses:
 *       202:
 *         description: Confirmation link queued.
 *         content:
 *           application/json:
 *             schema: { $ref: "#/components/schemas/MessageResponse" }
 *       400:
 *         description: "VALIDATION_FAILED, or PASSWORD_INCORRECT on fields[password]."
 *         content:
 *           application/json:
 *             schema: { $ref: "#/components/schemas/Error" }
 *       401: { $ref: "#/components/responses/Unauthenticated" }
 *       409:
 *         description: "EMAIL_TAKEN, on fields[newEmail]."
 *         content:
 *           application/json:
 *             schema: { $ref: "#/components/schemas/Error" }
 *       429: { $ref: "#/components/responses/RateLimited" }
 */
authRouter.post("/email/change", requireAuth, emailChangeLimiter, validate(rules.changeEmailRules), controller.changeEmail);

/**
 * @openapi
 * /api/v1/auth/email/change/confirm:
 *   post:
 *     tags: ["Auth: email flows"]
 *     summary: Confirm an email change with the token from the link
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [token]
 *             properties:
 *               token: { $ref: "#/components/schemas/Token" }
 *     responses:
 *       204: { description: Email changed. }
 *       400:
 *         description: TOKEN_INVALID.
 *         content:
 *           application/json:
 *             schema: { $ref: "#/components/schemas/Error" }
 *       409:
 *         description: EMAIL_TAKEN. Someone registered the address in the meantime.
 *         content:
 *           application/json:
 *             schema: { $ref: "#/components/schemas/Error" }
 *       429: { $ref: "#/components/responses/RateLimited" }
 */
authRouter.post("/email/change/confirm", tokenLimiter, validate(rules.tokenRules), controller.confirmEmailChange);

module.exports = { authRouter };
