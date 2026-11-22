// Products and two carts that show every cart line state (F2: "every state is reachable
// from seeded data"). Runs after the users seeder. The catalog (M2) replaces these products.
//
// Ana (customer1@my-store.local), nothing to do, opens /cart and sees:
//   Desk lamp ×3 with 1 left (INSUFFICIENT_STOCK), Notebook with "price changed from $10.00",
//   Mechanical pencil (OUT_OF_STOCK), Vintage poster (DISCONTINUED), Wireless mouse (AVAILABLE).
// Ben (customer2@my-store.local) can check out at once. While his hold is live, Ana's
// Desk lamp line reads HELD_BY_OTHERS.
const CUSTOMERS = { ana: "customer1@my-store.local", ben: "customer2@my-store.local" };

const PRODUCTS = [
  { name: "Desk lamp", price: 6000, on_hand: 1, status: "active" },
  { name: "Notebook", price: 1200, on_hand: 50, status: "active" },
  { name: "Mechanical pencil", price: 450, on_hand: 0, status: "active" },
  { name: "Vintage poster", price: 2000, on_hand: 3, status: "discontinued" },
  { name: "Wireless mouse", price: 2500, on_hand: 10, status: "active" },
  { name: "Coffee mug", price: 1500, on_hand: 4, status: "active" },
];

// [customer, product name, quantity, last seen price or null for the current price]
const LINES = [
  ["ana", "Desk lamp", 3, null],
  ["ana", "Notebook", 2, 1000],
  ["ana", "Mechanical pencil", 1, null],
  ["ana", "Vintage poster", 1, null],
  ["ana", "Wireless mouse", 1, null],
  ["ben", "Desk lamp", 1, null],
  ["ben", "Coffee mug", 2, null],
  ["ben", "Wireless mouse", 1, null],
];

module.exports = {
  async up(queryInterface) {
    const { sequelize } = queryInterface;
    const [existing] = await sequelize.query("SELECT 1 FROM products WHERE name = 'Desk lamp' LIMIT 1");
    // Re-running the seeder leaves the demo data alone.
    if (existing.length > 0) return;

    const [users] = await sequelize.query("SELECT id, email FROM users WHERE email IN (:emails)", {
      replacements: { emails: Object.values(CUSTOMERS) },
    });
    const userIds = Object.fromEntries(
      Object.entries(CUSTOMERS).map(([key, email]) => [key, users.find((user) => user.email === email)?.id]),
    );
    if (!userIds.ana || !userIds.ben) {
      throw new Error("Seed the users first: the cart demo needs customer1 and customer2.");
    }

    await sequelize.transaction(async (transaction) => {
      const now = new Date();
      await queryInterface.bulkInsert(
        "products",
        PRODUCTS.map((product) => ({ ...product, created_at: now, updated_at: now })),
        { transaction },
      );
      const [products] = await sequelize.query("SELECT id, name, price FROM products WHERE name IN (:names)", {
        replacements: { names: PRODUCTS.map((product) => product.name) },
        transaction,
      });
      const productsByName = new Map(products.map((product) => [product.name, product]));

      await queryInterface.bulkInsert(
        "carts",
        Object.values(userIds).map((userId) => ({ user_id: userId, created_at: now, updated_at: now })),
        { transaction },
      );
      const [carts] = await sequelize.query("SELECT id, user_id FROM carts WHERE user_id IN (:ids)", {
        replacements: { ids: Object.values(userIds) },
        transaction,
      });
      const cartIdFor = (key) => carts.find((cart) => String(cart.user_id) === String(userIds[key])).id;

      await queryInterface.bulkInsert(
        "cart_items",
        LINES.map(([customer, name, quantity, lastSeenPrice], index) => {
          const product = productsByName.get(name);
          // Spaced a second apart, so lines list in the order above.
          const at = new Date(now.getTime() + index * 1000);
          return {
            cart_id: cartIdFor(customer),
            product_id: product.id,
            quantity,
            last_seen_price: lastSeenPrice ?? product.price,
            created_at: at,
            updated_at: at,
          };
        }),
        { transaction },
      );
    });
  },

  async down(queryInterface) {
    const { sequelize } = queryInterface;
    const names = PRODUCTS.map((product) => product.name);
    await sequelize.transaction(async (transaction) => {
      await sequelize.query(
        `DELETE FROM reservations WHERE id IN (
           SELECT reservation_id FROM reservation_items ri JOIN products p ON p.id = ri.product_id WHERE p.name IN (:names))`,
        { replacements: { names }, transaction },
      );
      await sequelize.query(
        "DELETE FROM cart_items WHERE product_id IN (SELECT id FROM products WHERE name IN (:names))",
        { replacements: { names }, transaction },
      );
      await sequelize.query("DELETE FROM products WHERE name IN (:names)", { replacements: { names }, transaction });
    });
  },
};
