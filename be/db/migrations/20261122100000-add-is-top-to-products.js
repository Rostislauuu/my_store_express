// isTop: an item the store highlights with a "Top" badge (ITEMS_DFA section 6).
// Every existing row gets false from the default, without a table rewrite (Postgres 11+).
// Then one data fix: "Ros test item" is the store's first top item. Matching by lower(name) uses
// the unique index products_name_lower_key. A database without that item updates no rows.
module.exports = {
  async up(queryInterface) {
    await queryInterface.sequelize.transaction((transaction) =>
      queryInterface.sequelize.query(
        `
        ALTER TABLE products ADD COLUMN is_top boolean NOT NULL DEFAULT false;
        UPDATE products SET is_top = true WHERE lower(name) = 'ros test item';
        `,
        { transaction },
      ),
    );
  },

  async down(queryInterface) {
    await queryInterface.sequelize.query("ALTER TABLE products DROP COLUMN is_top;");
  },
};
