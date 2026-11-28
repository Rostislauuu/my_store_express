// At most one top item (CRON_DFA section 6). A partial unique index on a constant: every row
// where is_top is true has the same key, so a second one is a duplicate.
module.exports = {
  async up(queryInterface) {
    await queryInterface.sequelize.transaction(async (transaction) => {
      const [[{ count }]] = await queryInterface.sequelize.query(
        "SELECT count(*)::int AS count FROM products WHERE is_top",
        { transaction },
      );
      if (count > 1) {
        throw new Error(
          `${count} products have is_top = true; at most one may. ` +
            "Clear the extra ones (UPDATE products SET is_top = false WHERE id <> <the one to keep>), then migrate again.",
        );
      }
      await queryInterface.sequelize.query(
        "CREATE UNIQUE INDEX products_one_top_idx ON products ((true)) WHERE is_top;",
        { transaction },
      );
    });
  },

  async down(queryInterface) {
    await queryInterface.sequelize.query("DROP INDEX products_one_top_idx;");
  },
};
