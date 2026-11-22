const { DataTypes, Model } = require("sequelize");

const STATUSES = ["pending", "sending", "sent", "failed"];

// Transactional outbox: an email is a row written in the same transaction as the
// change it reports, then sent later by modules/email. If the transaction rolls
// back, the email never existed; if the provider is down, the row waits for a retry.
module.exports = (sequelize) => {
  class EmailOutbox extends Model {
    static associate({ User }) {
      EmailOutbox.belongsTo(User, { foreignKey: "userId", as: "user" });
    }
  }

  EmailOutbox.init(
    {
      id: { type: DataTypes.BIGINT, autoIncrement: true, primaryKey: true },
      userId: { type: DataTypes.BIGINT },
      toEmail: { type: DataTypes.STRING(254), allowNull: false },
      // A template name from modules/email/email.templates.js, not rendered content.
      // Providers with their own templates (SendGrid dynamic templates) map the name to an id.
      template: { type: DataTypes.STRING(64), allowNull: false },
      data: { type: DataTypes.JSONB, allowNull: false, defaultValue: {} },
      status: {
        type: DataTypes.STRING(16),
        allowNull: false,
        defaultValue: "pending",
        validate: { isIn: [STATUSES] },
      },
      attempts: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
      // The database's clock, not this process's: claimDueRows compares it with now() in
      // SQL, so an API clock even a millisecond ahead of Postgres would leave a new row
      // "not due yet" and the flush after commit would send nothing.
      nextAttemptAt: { type: DataTypes.DATE, allowNull: false, defaultValue: sequelize.fn("now") },
      lastError: { type: DataTypes.TEXT },
      provider: { type: DataTypes.STRING(32) },
      providerMessageId: { type: DataTypes.STRING(255) },
      sentAt: { type: DataTypes.DATE },
    },
    {
      sequelize,
      modelName: "EmailOutbox",
      tableName: "email_outbox",
      underscored: true,
    },
  );

  return EmailOutbox;
};
