const { DataTypes, Model, Op } = require("sequelize");

const PURPOSES = ["email_verify", "password_reset", "email_change"];

// One-time email tokens (stage B). Only the SHA-256 of the token is stored.
module.exports = (sequelize) => {
  class AuthToken extends Model {
    static associate({ User }) {
      AuthToken.belongsTo(User, { foreignKey: "userId", as: "user" });
    }

    isUsable(now = new Date()) {
      return !this.consumedAt && this.expiresAt > now;
    }
  }

  AuthToken.init(
    {
      id: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
      userId: { type: DataTypes.BIGINT, allowNull: false },
      purpose: { type: DataTypes.STRING(32), allowNull: false, validate: { isIn: [PURPOSES] } },
      tokenHash: { type: DataTypes.CHAR(64), allowNull: false, unique: true },
      newEmail: { type: DataTypes.STRING(254) },
      expiresAt: { type: DataTypes.DATE, allowNull: false },
      consumedAt: { type: DataTypes.DATE },
    },
    {
      sequelize,
      modelName: "AuthToken",
      tableName: "auth_tokens",
      underscored: true,
      updatedAt: false,
      scopes: {
        // A function, so "now" is evaluated per query.
        usable: () => ({ where: { consumedAt: null, expiresAt: { [Op.gt]: new Date() } } }),
      },
    },
  );

  AuthToken.PURPOSES = PURPOSES;
  return AuthToken;
};
