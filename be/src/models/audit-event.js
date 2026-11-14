const { DataTypes, Model } = require("sequelize");

// Security log. user_id is the subject, actor_user_id who did it when that's someone else.
module.exports = (sequelize) => {
  class AuditEvent extends Model {
    static associate({ User }) {
      AuditEvent.belongsTo(User, { foreignKey: "userId", as: "subject" });
      AuditEvent.belongsTo(User, { foreignKey: "actorUserId", as: "actor" });
    }
  }

  AuditEvent.init(
    {
      id: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
      type: { type: DataTypes.STRING(48), allowNull: false },
      userId: { type: DataTypes.BIGINT },
      actorUserId: { type: DataTypes.BIGINT },
      ip: { type: DataTypes.INET },
      userAgent: { type: DataTypes.STRING(512) },
      metadata: { type: DataTypes.JSONB, allowNull: false, defaultValue: {} },
    },
    {
      sequelize,
      modelName: "AuditEvent",
      tableName: "audit_events",
      underscored: true,
      updatedAt: false,
    },
  );

  return AuditEvent;
};
