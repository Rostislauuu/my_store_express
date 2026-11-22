const { DataTypes, Model } = require("sequelize");

const { normalizeEmail } = require("../shared/auth/normalize-email");
const { hashPassword } = require("../shared/auth/password");
const { ROLES } = require("../shared/auth/roles");

module.exports = (sequelize) => {
  class User extends Model {
    static associate({ Session, AuthToken, AuditEvent, EmailOutbox, Cart, Reservation }) {
      User.hasMany(Session, { foreignKey: "userId", as: "sessions" });
      User.hasMany(AuthToken, { foreignKey: "userId", as: "authTokens" });
      User.hasMany(AuditEvent, { foreignKey: "userId", as: "auditEvents" });
      User.hasMany(EmailOutbox, { foreignKey: "userId", as: "emails" });
      User.hasOne(Cart, { foreignKey: "userId", as: "cart" });
      User.hasMany(Reservation, { foreignKey: "userId", as: "reservations" });
    }

    // Locks every active admin row, always in id order so two callers can't deadlock.
    // Callers that might remove an admin (demote, delete) take this lock first,
    // then check that at least one admin remains.
    static lockActiveAdmins(transaction) {
      return User.findAll({
        where: { role: "admin" },
        attributes: ["id"],
        order: [["id", "ASC"]],
        lock: transaction.LOCK.UPDATE,
        transaction,
      });
    }
  }

  User.init(
    {
      // bigint: pg returns it as a string. Serializers convert to a number.
      id: { type: DataTypes.BIGINT, autoIncrement: true, primaryKey: true },
      email: {
        type: DataTypes.STRING(254),
        allowNull: false,
        unique: true,
        validate: { isEmail: true, len: [3, 254] },
        // SEQ-12. The users_email_normalized_check constraint backs this up for raw SQL.
        set(value) {
          this.setDataValue("email", normalizeEmail(value));
        },
      },
      emailVerifiedAt: { type: DataTypes.DATE },
      passwordHash: { type: DataTypes.TEXT },
      // Never stored. Setting it makes beforeSave hash it into passwordHash.
      password: { type: DataTypes.VIRTUAL, validate: { len: [8, 128] } },
      name: { type: DataTypes.STRING(80), allowNull: false, validate: { len: [1, 80] } },
      role: {
        type: DataTypes.STRING(16),
        allowNull: false,
        defaultValue: "customer",
        validate: { isIn: [ROLES] },
      },
      tokenVersion: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
      lastLoginAt: { type: DataTypes.DATE },
      deletedAt: { type: DataTypes.DATE },
    },
    {
      sequelize,
      modelName: "User",
      tableName: "users",
      underscored: true,
      // Deleted (anonymized) accounts are invisible and the hash is never loaded by accident.
      defaultScope: {
        attributes: { exclude: ["passwordHash"] },
        where: { deletedAt: null },
      },
      scopes: {
        // For the few places that verify or change a password.
        withSecrets: { where: { deletedAt: null } },
      },
      hooks: {
        // SEQ-13. bulkCreate and bulkInsert skip this, so the seeder hashes explicitly.
        async beforeSave(user) {
          if (user.changed("password") && user.password) {
            user.passwordHash = await hashPassword(user.password);
          }
        },
      },
    },
  );

  return User;
};
