const { DataTypes, Model } = require("sequelize");

// One product in a hold, at the price that was on screen when the hold was created.
module.exports = (sequelize) => {
  class ReservationItem extends Model {
    static associate({ Reservation, Product }) {
      ReservationItem.belongsTo(Reservation, { foreignKey: "reservationId", as: "reservation" });
      ReservationItem.belongsTo(Product, { foreignKey: "productId", as: "product" });
    }
  }

  ReservationItem.init(
    {
      reservationId: { type: DataTypes.UUID, primaryKey: true },
      productId: { type: DataTypes.BIGINT, primaryKey: true },
      quantity: { type: DataTypes.INTEGER, allowNull: false, validate: { min: 1 } },
      // In cents. Locked at checkout.
      unitPrice: { type: DataTypes.INTEGER, allowNull: false, validate: { min: 0 } },
    },
    {
      sequelize,
      modelName: "ReservationItem",
      tableName: "reservation_items",
      underscored: true,
      timestamps: false,
    },
  );

  return ReservationItem;
};
