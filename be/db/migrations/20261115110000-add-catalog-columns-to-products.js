// The catalog's columns and indexes on products (ITEMS_DFA section 6, SEQ-19).
// Adding a column with a constant default doesn't rewrite the table (Postgres 11+).
module.exports = {
  async up(queryInterface) {
    await queryInterface.sequelize.transaction((transaction) =>
      queryInterface.sequelize.query(
        `
        ALTER TABLE products ADD COLUMN description varchar(2000) NOT NULL DEFAULT '';
        -- One item per name, ignoring case. Fails if duplicates exist: db:reset rebuilds local data.
        CREATE UNIQUE INDEX products_name_lower_key ON products (lower(name));
        -- The public list always filters by status; staff filter by it sometimes.
        CREATE INDEX products_status_created_at_idx ON products (status, created_at DESC, id DESC);
        -- The staff list with every status.
        CREATE INDEX products_created_at_idx ON products (created_at DESC, id DESC);
        `,
        { transaction },
      ),
    );
  },

  async down(queryInterface) {
    await queryInterface.sequelize.transaction((transaction) =>
      queryInterface.sequelize.query(
        `
        DROP INDEX products_created_at_idx;
        DROP INDEX products_status_created_at_idx;
        DROP INDEX products_name_lower_key;
        ALTER TABLE products DROP COLUMN description;
        `,
        { transaction },
      ),
    );
  },
};
