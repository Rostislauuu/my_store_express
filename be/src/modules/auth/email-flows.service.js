// Stage B: everything that proves ownership of an inbox. Each flow writes its
// email_outbox rows in the same transaction as the change, so an email is never
// sent for a change that rolled back.
const { UniqueConstraintError } = require("sequelize");

const { authConfig } = require("../../config/auth");
const { env } = require("../../config/env");
const { AuthToken, User, sequelize } = require("../../models");
const { conflict, validationFailed } = require("../../shared/app-error");
const { normalizeEmail } = require("../../shared/auth/normalize-email");
const { createToken, hashToken, isWellFormedToken } = require("../../shared/auth/random-token");
const { recordAudit } = require("../audit");
const { enqueueEmail } = require("../email");

const { emailTaken, tokenInvalid } = require("./auth.errors");
const { assertPassword } = require("./reauth");
const { revokeAllSessions } = require("./session.service");

const linkTo = (path, token) => `${env.feUrl}${path}?token=${encodeURIComponent(token)}`;

// Makes every unused token of these purposes useless.
async function cancelPendingTokens(userId, purposes, { transaction }) {
  await AuthToken.update(
    { consumedAt: new Date() },
    { where: { userId, purpose: purposes, consumedAt: null }, transaction },
  );
}

// A new token makes the user's older unused ones of the same purpose useless.
async function issueToken(user, purpose, { newEmail = null, transaction }) {
  await cancelPendingTokens(user.id, [purpose], { transaction });
  const { token, hash } = createToken();
  await AuthToken.create(
    {
      userId: user.id,
      purpose,
      tokenHash: hash,
      newEmail,
      expiresAt: new Date(Date.now() + authConfig.tokenTtlMinutes[purpose] * 60 * 1000),
    },
    { transaction },
  );
  return token;
}

// Locks the user, then the token (the same order as everything else that locks
// users), checks the token and consumes it. Throws TOKEN_INVALID otherwise.
async function consumeToken(token, purpose, transaction) {
  if (!isWellFormedToken(token)) throw tokenInvalid();
  const candidate = await AuthToken.findOne({
    where: { tokenHash: hashToken(token), purpose },
    transaction,
  });
  if (!candidate) throw tokenInvalid();

  const user = await User.scope("withSecrets").findByPk(candidate.userId, {
    lock: transaction.LOCK.UPDATE,
    transaction,
  });
  const row = await AuthToken.findByPk(candidate.id, { lock: transaction.LOCK.UPDATE, transaction });
  if (!user || !row || !row.isUsable()) throw tokenInvalid();

  await row.update({ consumedAt: new Date() }, { transaction });
  return { row, user };
}

async function sendVerificationEmail(user, { transaction }) {
  const token = await issueToken(user, "email_verify", { transaction });
  await enqueueEmail(
    {
      to: user.email,
      template: "verify-email",
      data: { name: user.name, url: linkTo("/verify-email", token) },
      userId: user.id,
    },
    { transaction },
  );
}

async function resendVerification(user) {
  if (user.emailVerifiedAt) {
    throw conflict("EMAIL_ALREADY_VERIFIED", "Your email is already verified.");
  }
  await sequelize.transaction((transaction) => sendVerificationEmail(user, { transaction }));
}

async function verifyEmail(token, req) {
  await sequelize.transaction(async (transaction) => {
    const { user } = await consumeToken(token, "email_verify", transaction);
    if (!user.emailVerifiedAt) {
      await user.update({ emailVerifiedAt: new Date() }, { transaction });
    }
    await recordAudit("email_verified", { subjectId: user.id, req, transaction });
  });
}

// Same outcome whether or not the account exists, so the response reveals nothing.
async function requestPasswordReset(email, req) {
  const user = await User.findOne({ where: { email: normalizeEmail(email) } });
  if (!user) return;

  await sequelize.transaction(async (transaction) => {
    const token = await issueToken(user, "password_reset", { transaction });
    await enqueueEmail(
      {
        to: user.email,
        template: "password-reset",
        data: { name: user.name, url: linkTo("/reset-password", token) },
        userId: user.id,
      },
      { transaction },
    );
    await recordAudit("password_reset_requested", { subjectId: user.id, req, transaction });
  });
}

async function resetPassword({ token, newPassword }, req) {
  await sequelize.transaction(async (transaction) => {
    const { user } = await consumeToken(token, "password_reset", transaction);
    if (newPassword.trim().toLowerCase() === user.email) {
      throw validationFailed([{ field: "newPassword", message: "Don't use your email as your password." }]);
    }

    user.password = newPassword;
    user.tokenVersion += 1;
    // Opening the link proves the inbox is theirs.
    user.emailVerifiedAt ??= new Date();
    await user.save({ transaction });

    await revokeAllSessions(user.id, { reason: "password_reset", transaction });
    // Someone who knew the old password may have asked to move the account to their inbox.
    // Resetting must end that too, or their confirm link takes the account back.
    await cancelPendingTokens(user.id, ["email_change"], { transaction });
    await recordAudit("password_reset", { subjectId: user.id, req, transaction });
    await enqueueEmail(
      { to: user.email, template: "password-changed", data: { name: user.name }, userId: user.id },
      { transaction },
    );
  });
}

async function requestEmailChange(currentUser, { newEmail, password }, req) {
  await sequelize.transaction(async (transaction) => {
    const user = await User.scope("withSecrets").findByPk(currentUser.id, {
      lock: transaction.LOCK.UPDATE,
      transaction,
    });
    await assertPassword(user, password);

    const target = normalizeEmail(newEmail);
    if (target === user.email) {
      throw validationFailed([{ field: "newEmail", message: "That's already your email." }]);
    }
    // Includes deleted accounts, whose anonymized emails can't collide anyway.
    if ((await User.unscoped().count({ where: { email: target }, transaction })) > 0) {
      throw emailTaken("newEmail");
    }

    const token = await issueToken(user, "email_change", { newEmail: target, transaction });
    await enqueueEmail(
      {
        to: target,
        template: "email-change-confirm",
        data: { name: user.name, url: linkTo("/confirm-email-change", token) },
        userId: user.id,
      },
      { transaction },
    );
    await enqueueEmail(
      {
        to: user.email,
        template: "email-change-requested",
        data: { name: user.name, newEmail: target },
        userId: user.id,
      },
      { transaction },
    );
    await recordAudit("email_change_requested", {
      subjectId: user.id,
      req,
      metadata: { newEmail: target },
      transaction,
    });
  });
}

async function confirmEmailChange(token, req) {
  try {
    await sequelize.transaction(async (transaction) => {
      const { row, user } = await consumeToken(token, "email_change", transaction);
      const oldEmail = user.email;

      // The unique index settles a race with someone registering this email meanwhile.
      await user.update({ email: row.newEmail, emailVerifiedAt: new Date() }, { transaction });
      // Links sent to the old address stop working: a verify link must not verify the new
      // one, and the old inbox must not reset the password of an account it no longer owns.
      await cancelPendingTokens(user.id, ["email_verify", "password_reset"], { transaction });
      await recordAudit("email_changed", {
        subjectId: user.id,
        req,
        metadata: { from: oldEmail, to: row.newEmail },
        transaction,
      });
      await enqueueEmail(
        { to: oldEmail, template: "email-changed", data: { name: user.name, newEmail: row.newEmail }, userId: user.id },
        { transaction },
      );
    });
  } catch (error) {
    if (error instanceof UniqueConstraintError) throw emailTaken();
    throw error;
  }
}

module.exports = {
  cancelPendingTokens,
  sendVerificationEmail,
  resendVerification,
  verifyEmail,
  requestPasswordReset,
  resetPassword,
  requestEmailChange,
  confirmEmailChange,
};
