const { DataTypes, Model } = require("sequelize");

// One per customer, created by the first write. The row carries no state: it's the
// lock that queues one customer's requests from several tabs. Lock order everywhere
// is cart, then reservation, then products (in id order), so nothing deadlocks.
module.exports = (sequelize) => {
  class Cart extends Model {
    static associate({ User, CartItem, Product }) {
      Cart.belongsTo(User, { foreignKey: "userId", as: "user" });
      Cart.hasMany(CartItem, { foreignKey: "cartId", as: "items" });
      Cart.belongsToMany(Product, { through: CartItem, foreignKey: "cartId", otherKey: "productId", as: "products" });
    }

    // Creates the cart if it's missing, then locks it for the rest of the transaction.
    // Every cart write starts here.
    static async lockForUser(userId, transaction) {
      await sequelize.query(
        "INSERT INTO carts (user_id) VALUES (:userId) ON CONFLICT (user_id) DO NOTHING",
        { replacements: { userId }, transaction },
      );
      return Cart.findOne({ where: { userId }, lock: transaction.LOCK.UPDATE, transaction });
    }
  }

  Cart.init(
    {
      id: { type: DataTypes.BIGINT, autoIncrement: true, primaryKey: true },
      userId: { type: DataTypes.BIGINT, allowNull: false, unique: true },
    },
    {
      sequelize,
      modelName: "Cart",
      tableName: "carts",
      underscored: true,
    },
  );

  return Cart;
};
