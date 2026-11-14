// Thin handlers: read req.valid, call a service, set or clear cookies, shape the response.
const {
  clearSessionCookies,
  readRefreshCookie,
  setAccessCookie,
  setSessionCookies,
} = require("../../shared/auth/cookies");

const authService = require("./auth.service");
const emailFlows = require("./email-flows.service");
const { toPublicUser } = require("./auth.serializer");
const { refreshSession } = require("./session.service");

async function register(req, res) {
  const { user, accessToken, refreshToken } = await authService.register(req.valid, req);
  setSessionCookies(res, { accessToken, refreshToken });
  res.status(201).json({ user: toPublicUser(user) });
}

async function login(req, res) {
  const { user, accessToken, refreshToken } = await authService.login(req.valid, req);
  setSessionCookies(res, { accessToken, refreshToken });
  res.json({ user: toPublicUser(user) });
}

async function refresh(req, res) {
  try {
    const { accessToken, refreshToken } = await refreshSession(readRefreshCookie(req), req);
    if (refreshToken) setSessionCookies(res, { accessToken, refreshToken });
    else setAccessCookie(res, accessToken);
    res.status(204).end();
  } catch (error) {
    clearSessionCookies(res);
    throw error;
  }
}

async function logout(req, res) {
  await authService.logout(req);
  clearSessionCookies(res);
  res.status(204).end();
}

function me(req, res) {
  res.json({ user: toPublicUser(req.user) });
}

async function changePassword(req, res) {
  const { user, accessToken } = await authService.changePassword(req.user, req.sessionId, req.valid, req);
  setAccessCookie(res, accessToken);
  res.json({ user: toPublicUser(user) });
}

async function deleteAccount(req, res) {
  await authService.deleteAccount(req.user, req.valid, req);
  clearSessionCookies(res);
  res.status(204).end();
}

async function verifyEmail(req, res) {
  await emailFlows.verifyEmail(req.valid.token, req);
  res.status(204).end();
}

async function resendVerification(req, res) {
  await emailFlows.resendVerification(req.user);
  res.status(202).json({ message: "We've sent a new verification link." });
}

async function forgotPassword(req, res) {
  await emailFlows.requestPasswordReset(req.valid.email, req);
  res.status(202).json({ message: "If an account exists, we've sent a reset link." });
}

async function resetPassword(req, res) {
  await emailFlows.resetPassword(req.valid, req);
  clearSessionCookies(res);
  res.status(204).end();
}

async function changeEmail(req, res) {
  await emailFlows.requestEmailChange(req.user, req.valid, req);
  res.status(202).json({ message: "Check your new inbox for a confirmation link." });
}

async function confirmEmailChange(req, res) {
  await emailFlows.confirmEmailChange(req.valid.token, req);
  res.status(204).end();
}

module.exports = {
  register,
  login,
  refresh,
  logout,
  me,
  changePassword,
  deleteAccount,
  verifyEmail,
  resendVerification,
  forgotPassword,
  resetPassword,
  changeEmail,
  confirmEmailChange,
};
