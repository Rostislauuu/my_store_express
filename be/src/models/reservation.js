const { DataTypes, Model, Op, fn } = require("sequelize");

const RESERVATION_STATUSES = ["pending", "confirmed", "expired", "released"];

// A checkout hold: stock held for 15 minutes until the customer clicks "Buy".
// A confirmed reservation is the order. There's no payment provider.
module.exports = (sequelize) => {
  class Reservation extends Model {
    static associate({ User, ReservationItem }) {
      Reservation.belongsTo(User, { foreignKey: "userId", as: "user" });
      Reservation.hasMany(ReservationItem, { foreignKey: "reservationId", as: "items" });
    }

    // A pending hold past expires_at already counts as expired, even before the sweep
    // writes the status.
    isLive(now = new Date()) {
      return this.status === "pending" && this.expiresAt > now;
    }

    // What a reader should be told: "expired" for a pending hold past its time.
    effectiveStatus(now = new Date()) {
      return this.status === "pending" && !this.isLive(now) ? "expired" : this.status;
    }
  }

  Reservation.init(
    {
      id: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
      userId: { type: DataTypes.BIGINT, allowNull: false },
      status: {
        type: DataTypes.STRING(16),
        allowNull: false,
        defaultValue: "pending",
        validate: { isIn: [RESERVATION_STATUSES] },
      },
      expiresAt: { type: DataTypes.DATE, allowNull: false },
      confirmedAt: { type: DataTypes.DATE },
    },
    {
      sequelize,
      modelName: "Reservation",
      tableName: "reservations",
      underscored: true,
      // SEQ-10
      scopes: {
        pending: { where: { status: "pending" } },
        expiredHolds: { where: { status: "pending", expiresAt: { [Op.lte]: fn("now") } } },
      },
    },
  );

  return Reservation;
};

module.exports.RESERVATION_STATUSES = RESERVATION_STATUSES;
