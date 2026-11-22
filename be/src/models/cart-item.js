const { DataTypes, Model } = require("sequelize");

// A cart line: what the customer intends to buy. It holds no stock. Its state
// (available, out of stock, price changed...) is derived on every read, never stored.
module.exports = (sequelize) => {
  class CartItem extends Model {
    static associate({ Cart, Product }) {
      CartItem.belongsTo(Cart, { foreignKey: "cartId", as: "cart" });
      CartItem.belongsTo(Product, { foreignKey: "productId", as: "product" });
    }
  }

  CartItem.init(
    {
      // Composite key: a product appears once per cart, and lines are addressed by product.
      cartId: { type: DataTypes.BIGINT, primaryKey: true },
      productId: { type: DataTypes.BIGINT, primaryKey: true },
      quantity: { type: DataTypes.INTEGER, allowNull: false, validate: { min: 1, max: 99 } },
      // In cents. The price the customer last saw (add, "Got it", or a checkout).
      lastSeenPrice: { type: DataTypes.INTEGER, allowNull: false, validate: { min: 0 } },
    },
    {
      sequelize,
      modelName: "CartItem",
      tableName: "cart_items",
      underscored: true,
    },
  );

  return CartItem;
};
