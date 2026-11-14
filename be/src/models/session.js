const { DataTypes, Model } = require("sequelize");

// One row per sign-in. The refresh token rotates on every use; the previous hash
// is kept to tell a two-tab race (grace period) from a stolen token (reuse).
module.exports = (sequelize) => {
  class Session extends Model {
    static associate({ User }) {
      Session.belongsTo(User, { foreignKey: "userId", as: "user" });
    }

    isActive(now = new Date()) {
      return !this.revokedAt && this.expiresAt > now && this.absoluteExpiresAt > now;
    }
  }

  Session.init(
    {
      id: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
      userId: { type: DataTypes.BIGINT, allowNull: false },
      refreshTokenHash: { type: DataTypes.CHAR(64), allowNull: false, unique: true },
      previousTokenHash: { type: DataTypes.CHAR(64) },
      rotatedAt: { type: DataTypes.DATE },
      expiresAt: { type: DataTypes.DATE, allowNull: false },
      absoluteExpiresAt: { type: DataTypes.DATE, allowNull: false },
      lastUsedAt: { type: DataTypes.DATE, allowNull: false },
      userAgent: { type: DataTypes.STRING(512) },
      ip: { type: DataTypes.INET },
      revokedAt: { type: DataTypes.DATE },
      revokedReason: { type: DataTypes.STRING(32) },
    },
    {
      sequelize,
      modelName: "Session",
      tableName: "sessions",
      underscored: true,
      updatedAt: false,
    },
  );

  return Session;
};
