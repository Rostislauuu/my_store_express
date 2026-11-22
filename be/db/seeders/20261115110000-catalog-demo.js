// More products for the catalog (ITEMS_DFA 4.1), so the Items and Products pages have
// enough rows to filter by status and created date, and to paginate. Runs after the cart
// demo, whose six products stay as they are. created_at is spread over the last 60 days.
// No pictures: seeders run in one SQL transaction and write no files. Staff add pictures
// by creating items.
const PRODUCTS = [
  ["Ceramic planter", 2400, 12, "active", 1],
  ["Linen tote bag", 1800, 30, "active", 2],
  ["Walnut desk organizer", 4500, 6, "active", 4],
  ["Cotton throw blanket", 5200, 3, "active", 6],
  ["Glass water carafe", 2200, 0, "active", 8],
  ["Brass bookends", 3900, 4, "discontinued", 10],
  ["Wool felt coasters", 1200, 40, "active", 12],
  ["Enamel camping mug", 1600, 2, "active", 15],
  ["Bamboo cutting board", 2800, 9, "active", 18],
  ["Leather card holder", 3500, 0, "discontinued", 21],
  ["Scented soy candle", 2000, 25, "active", 24],
  ["Stoneware bowl set", 4800, 5, "active", 27],
  ["Copper watering can", 6400, 1, "active", 30],
  ["Recycled paper journal", 1400, 50, "active", 33],
  ["Oak serving tray", 5600, 7, "active", 36],
  ["Canvas apron", 2600, 0, "active", 40],
  ["Marble pen holder", 3200, 8, "discontinued", 44],
  ["Woven storage basket", 3800, 11, "active", 48],
  ["Steel bottle opener", 900, 60, "active", 52],
  ["Terracotta herb pot", 1500, 14, "active", 55],
  ["Velvet cushion cover", 2900, 3, "active", 58],
  ["Hand-thrown vase", 7200, 2, "discontinued", 60],
];

module.exports = {
  async up(queryInterface) {
    const { sequelize } = queryInterface;
    const [existing] = await sequelize.query("SELECT 1 FROM products WHERE name = :name LIMIT 1", {
      replacements: { name: PRODUCTS[0][0] },
    });
    // Re-running the seeder leaves the demo data alone.
    if (existing.length > 0) return;

    const now = Date.now();
    const day = 24 * 60 * 60 * 1000;
    await queryInterface.bulkInsert(
      "products",
      PRODUCTS.map(([name, price, onHand, status, daysAgo]) => {
        const createdAt = new Date(now - daysAgo * day);
        return {
          name,
          description: "",
          price,
          on_hand: onHand,
          reserved: 0,
          status,
          created_at: createdAt,
          updated_at: createdAt,
        };
      }),
    );
  },

  async down(queryInterface) {
    await queryInterface.bulkDelete("products", { name: PRODUCTS.map(([name]) => name) });
  },
};
