const { DataTypes, Model, Op, col, where } = require("sequelize");

const PRODUCT_STATUSES = ["active", "discontinued"];

// Catalog-owned (ITEMS_DFA). Stock (on_hand, reserved) is changed only under a row lock,
// by modules/reservations. Names are unique ignoring case (products_name_lower_key).
module.exports = (sequelize) => {
  class Product extends Model {
    static associate({ Cart, CartItem, ProductImage, ReservationItem }) {
      Product.hasMany(CartItem, { foreignKey: "productId", as: "cartItems" });
      Product.belongsToMany(Cart, { through: CartItem, foreignKey: "productId", otherKey: "cartId", as: "carts" });
      Product.hasMany(ReservationItem, { foreignKey: "productId", as: "reservationItems" });
      // SEQ-7. Every picture, in order.
      Product.hasMany(ProductImage, { foreignKey: "productId", as: "images" });
      // The first picture only. The association scope lands in the JOIN's ON clause, so an
      // include stays a LEFT JOIN with at most one row per product: lists and counts stay exact.
      Product.hasOne(ProductImage, { foreignKey: "productId", as: "cover", scope: { position: 0 } });
    }
  }

  Product.init(
    {
      id: { type: DataTypes.BIGINT, autoIncrement: true, primaryKey: true },
      name: { type: DataTypes.STRING(120), allowNull: false, validate: { len: [1, 120] } },
      // Plain text, line breaks allowed. '' when there's none.
      description: { type: DataTypes.STRING(2000), allowNull: false, defaultValue: "" },
      // In cents.
      price: { type: DataTypes.INTEGER, allowNull: false, validate: { min: 0 } },
      status: {
        type: DataTypes.STRING(16),
        allowNull: false,
        defaultValue: "active",
        validate: { isIn: [PRODUCT_STATUSES] },
      },
      // Highlighted with a "Top" badge. Set in SQL for now; staff editing comes with the edit DFA.
      isTop: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
      onHand: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0, validate: { min: 0 } },
      reserved: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0, validate: { min: 0 } },
      // SEQ-12. Stock nobody holds. Customers see their own hold added back (evaluateLine).
      availableQuantity: {
        type: DataTypes.VIRTUAL,
        get() {
          return this.onHand - this.reserved;
        },
      },
    },
    {
      sequelize,
      modelName: "Product",
      tableName: "products",
      underscored: true,
      // SEQ-10
      scopes: {
        active: { where: { status: "active" } },
        inStock: { where: where(col("on_hand"), Op.gt, col("reserved")) },
      },
    },
  );

  return Product;
};

module.exports.PRODUCT_STATUSES = PRODUCT_STATUSES;
