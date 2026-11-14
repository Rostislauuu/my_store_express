const { Op } = require("sequelize");

const { authConfig } = require("../../config/auth");
const { Session, User, sequelize } = require("../../models");
const { unauthenticated } = require("../../shared/app-error");
const { signAccessToken } = require("../../shared/auth/access-token");
const { createToken, hashToken } = require("../../shared/auth/random-token");
const { requestMeta } = require("../../shared/request-meta");
const { recordAudit } = require("../audit");

const DAY_MS = 24 * 60 * 60 * 1000;
const addDays = (date, days) => new Date(date.getTime() + days * DAY_MS);
const earliest = (a, b) => (a < b ? a : b);

async function createSession(user, req, { transaction } = {}) {
  const { token: refreshToken, hash } = createToken();
  const now = new Date();
  const absoluteExpiresAt = addDays(now, authConfig.sessionAbsoluteTtlDays);
  const session = await Session.create(
    {
      userId: user.id,
      refreshTokenHash: hash,
      expiresAt: earliest(addDays(now, authConfig.refreshTokenTtlDays), absoluteExpiresAt),
      absoluteExpiresAt,
      lastUsedAt: now,
      ...requestMeta(req),
    },
    { transaction },
  );
  return { session, accessToken: signAccessToken(user, session.id), refreshToken };
}

/**
 * AUTH_DFA 3.3. Returns { accessToken, refreshToken } for a current token,
 * { accessToken, refreshToken: null } inside the two-tab grace period, and throws
 * 401 for anything else. Reuse after the grace period revokes the whole session.
 */
async function refreshSession(refreshToken, req) {
  if (!refreshToken) throw unauthenticated();
  const hash = hashToken(refreshToken);

  const outcome = await sequelize.transaction(async (transaction) => {
    // The row lock orders two refreshes of the same session.
    const session = await Session.findOne({
      where: { [Op.or]: [{ refreshTokenHash: hash }, { previousTokenHash: hash }] },
      lock: transaction.LOCK.UPDATE,
      transaction,
    });
    const now = new Date();
    if (!session || !session.isActive(now)) return { ok: false };

    const user = await User.findByPk(session.userId, { transaction });
    if (!user) return { ok: false };

    if (session.refreshTokenHash === hash) {
      const next = createToken();
      await session.update(
        {
          previousTokenHash: hash,
          refreshTokenHash: next.hash,
          rotatedAt: now,
          lastUsedAt: now,
          expiresAt: earliest(addDays(now, authConfig.refreshTokenTtlDays), session.absoluteExpiresAt),
        },
        { transaction },
      );
      return { ok: true, accessToken: signAccessToken(user, session.id), refreshToken: next.token };
    }

    // The token is the one rotated just before. Another tab probably won the race.
    const sinceRotation = now.getTime() - session.rotatedAt.getTime();
    if (sinceRotation <= authConfig.refreshReuseGraceSeconds * 1000) {
      return { ok: true, accessToken: signAccessToken(user, session.id), refreshToken: null };
    }

    // An old token came back: someone holds a copy. End the session for both holders.
    await session.update({ revokedAt: now, revokedReason: "reuse_detected" }, { transaction });
    await recordAudit("refresh_reuse_detected", {
      subjectId: user.id,
      req,
      metadata: { sessionId: session.id },
      transaction,
    });
    return { ok: false };
  });

  // Thrown after the transaction, so the revocation above is committed.
  if (!outcome.ok) throw unauthenticated();
  return { accessToken: outcome.accessToken, refreshToken: outcome.refreshToken };
}

async function revokeSession(sessionId, reason, { transaction } = {}) {
  const [count] = await Session.update(
    { revokedAt: new Date(), revokedReason: reason },
    { where: { id: sessionId, revokedAt: null }, transaction },
  );
  return count > 0;
}

async function revokeAllSessions(userId, { exceptSessionId, reason, transaction } = {}) {
  const where = { userId, revokedAt: null };
  if (exceptSessionId) where.id = { [Op.ne]: exceptSessionId };
  await Session.update({ revokedAt: new Date(), revokedReason: reason }, { where, transaction });
}

// The session a logout should end: from the access token, else the refresh token.
async function findSessionByRefreshToken(refreshToken) {
  if (!refreshToken) return null;
  return Session.findOne({ where: { refreshTokenHash: hashToken(refreshToken) } });
}

module.exports = {
  createSession,
  refreshSession,
  revokeSession,
  revokeAllSessions,
  findSessionByRefreshToken,
};
