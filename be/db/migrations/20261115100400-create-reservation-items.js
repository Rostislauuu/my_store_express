// What a hold contains, at the price that was on screen when it was created.
module.exports = {
  async up(queryInterface) {
    await queryInterface.sequelize.transaction((transaction) =>
      queryInterface.sequelize.query(
        `
        CREATE TABLE reservation_items (
          reservation_id uuid    NOT NULL REFERENCES reservations (id) ON DELETE CASCADE,
          product_id     bigint  NOT NULL REFERENCES products (id) ON DELETE RESTRICT,
          quantity       integer NOT NULL,
          -- In cents. Locked at checkout: later price changes don't touch it.
          unit_price     integer NOT NULL,
          PRIMARY KEY (reservation_id, product_id),
          CONSTRAINT reservation_items_quantity_check CHECK (quantity >= 1),
          CONSTRAINT reservation_items_unit_price_check CHECK (unit_price >= 0)
        );
        -- RESTRICT on products checks this column, so it needs an index.
        CREATE INDEX reservation_items_product_id_idx ON reservation_items (product_id);
        `,
        { transaction },
      ),
    );
  },

  async down(queryInterface) {
    await queryInterface.sequelize.query("DROP TABLE reservation_items;");
  },
};
