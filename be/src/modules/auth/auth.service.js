// Stage A: accounts and sessions (AUTH_DFA sequences 3.1 to 3.9).
const { UniqueConstraintError } = require("sequelize");

const { AuthToken, Session, User, sequelize } = require("../../models");
const { unauthenticated } = require("../../shared/app-error");
const { signAccessToken, verifyAccessToken } = require("../../shared/auth/access-token");
const { readAccessCookie, readRefreshCookie } = require("../../shared/auth/cookies");
const { normalizeEmail } = require("../../shared/auth/normalize-email");
const { getDummyHash, needsRehash, verifyPassword } = require("../../shared/auth/password");
const { recordAudit } = require("../audit");
const { deleteForUser: deleteCartForUser } = require("../cart");
const { enqueueEmail } = require("../email");

const { emailTaken, invalidCredentials, lastAdmin } = require("./auth.errors");
const { cancelPendingTokens, sendVerificationEmail } = require("./email-flows.service");
const { assertPassword } = require("./reauth");
const {
  createSession,
  findSessionByRefreshToken,
  revokeAllSessions,
  revokeSession,
} = require("./session.service");

async function register({ email, name, password }, req) {
  try {
    return await sequelize.transaction(async (transaction) => {
      // The unique index, not a lookup first, settles two registrations racing for one email.
      const user = await User.create({ email, name, password }, { transaction });
      const { accessToken, refreshToken } = await createSession(user, req, { transaction });
      await recordAudit("registered", { subjectId: user.id, req, transaction });
      await enqueueEmail(
        { to: user.email, template: "welcome", data: { name: user.name }, userId: user.id },
        { transaction },
      );
      await sendVerificationEmail(user, { transaction });
      return { user, accessToken, refreshToken };
    });
  } catch (error) {
    if (error instanceof UniqueConstraintError) throw emailTaken("email");
    throw error;
  }
}

async function login({ email, password }, req) {
  const normalized = normalizeEmail(email);
  const user = await User.scope("withSecrets").findOne({ where: { email: normalized } });

  if (!user) {
    // Same work as a real check, so response time doesn't reveal unknown emails.
    await verifyPassword(await getDummyHash(), password);
    await recordAudit("login_failed", { req, metadata: { email: normalized, reason: "unknown_email" } });
    throw invalidCredentials();
  }
  if (!(await verifyPassword(user.passwordHash, password))) {
    await recordAudit("login_failed", { subjectId: user.id, req, metadata: { reason: "wrong_password" } });
    throw invalidCredentials();
  }

  return sequelize.transaction(async (transaction) => {
    // Hash parameters changed since this hash was made: store a fresh one.
    if (needsRehash(user.passwordHash)) user.password = password;
    user.lastLoginAt = new Date();
    await user.save({ transaction });
    const { accessToken, refreshToken } = await createSession(user, req, { transaction });
    await recordAudit("login_succeeded", { subjectId: user.id, req, transaction });
    return { user, accessToken, refreshToken };
  });
}

// Always succeeds. Ends the session named by the access token (even an expired one),
// or else by the refresh token.
async function logout(req) {
  let sessionId = null;
  let userId = null;

  const accessToken = readAccessCookie(req);
  if (accessToken) {
    try {
      const claims = verifyAccessToken(accessToken, { ignoreExpiration: true });
      sessionId = claims.sid;
      userId = claims.sub;
    } catch {
      // Tampered token: fall back to the refresh cookie.
    }
  }
  if (!sessionId) {
    const session = await findSessionByRefreshToken(readRefreshCookie(req));
    sessionId = session?.id ?? null;
    userId = session?.userId ?? null;
  }

  if (sessionId && (await revokeSession(sessionId, "logout"))) {
    await recordAudit("logout", { subjectId: userId, req, metadata: { sessionId } });
  }
}

async function changePassword(currentUser, sessionId, { currentPassword, newPassword }, req) {
  return sequelize.transaction(async (transaction) => {
    // The row lock makes a second concurrent change verify against the first one's result.
    const user = await User.scope("withSecrets").findByPk(currentUser.id, {
      lock: transaction.LOCK.UPDATE,
      transaction,
    });
    if (!user) throw unauthenticated();
    await assertPassword(user, currentPassword, {
      field: "currentPassword",
      code: "CURRENT_PASSWORD_INCORRECT",
    });

    user.password = newPassword;
    // Every access token issued before now stops working, including other devices'.
    user.tokenVersion += 1;
    await user.save({ transaction });

    await revokeAllSessions(user.id, { exceptSessionId: sessionId, reason: "password_changed", transaction });
    // An email change asked for with the old password ends with it (see resetPassword).
    await cancelPendingTokens(user.id, ["email_change"], { transaction });
    await recordAudit("password_changed", { subjectId: user.id, req, transaction });
    await enqueueEmail(
      { to: user.email, template: "password-changed", data: { name: user.name }, userId: user.id },
      { transaction },
    );
    // This device stays signed in with a token carrying the new version.
    return { user, accessToken: signAccessToken(user, sessionId) };
  });
}

// Anonymizes instead of deleting, so orders (M5) keep their foreign key.
async function deleteAccount(currentUser, { password }, req) {
  await sequelize.transaction(async (transaction) => {
    // Admin locks first, in id order, then the user row: the same order as role changes.
    const admins = currentUser.role === "admin" ? await User.lockActiveAdmins(transaction) : null;
    const user = await User.scope("withSecrets").findByPk(currentUser.id, {
      lock: transaction.LOCK.UPDATE,
      transaction,
    });
    if (!user) throw unauthenticated();
    await assertPassword(user, password);
    if (user.role === "admin" && (admins ?? (await User.lockActiveAdmins(transaction))).length <= 1) {
      throw lastAdmin();
    }

    // A pending hold is released, so its stock returns, and the cart is deleted (CART_DFA 4.5).
    await deleteCartForUser(user.id, { transaction });

    // Queued before anonymizing, while the real address is still known.
    await enqueueEmail(
      { to: user.email, template: "account-deleted", data: { name: user.name }, userId: user.id },
      { transaction },
    );
    await Session.destroy({ where: { userId: user.id }, transaction });
    await AuthToken.destroy({ where: { userId: user.id }, transaction });
    await user.update(
      {
        // Keeps the unique index happy and frees the real address for a new account.
        email: `deleted-${user.id}@deleted.invalid`,
        name: "Deleted user",
        passwordHash: null,
        emailVerifiedAt: null,
        deletedAt: new Date(),
        tokenVersion: user.tokenVersion + 1,
      },
      { transaction },
    );
    await recordAudit("account_deleted", { subjectId: user.id, req, transaction });
  });
}

module.exports = { register, login, logout, changePassword, deleteAccount };
