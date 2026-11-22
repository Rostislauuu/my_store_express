// A line is addressed by product, so the key is (cart_id, product_id) and there's no line id.
// Products are discontinued, never deleted, hence RESTRICT.
module.exports = {
  async up(queryInterface) {
    await queryInterface.sequelize.transaction((transaction) =>
      queryInterface.sequelize.query(
        `
        CREATE TABLE cart_items (
          cart_id         bigint      NOT NULL REFERENCES carts (id) ON DELETE CASCADE,
          product_id      bigint      NOT NULL REFERENCES products (id) ON DELETE RESTRICT,
          quantity        integer     NOT NULL,
          -- In cents. The price the customer last saw, for the "price changed" notice.
          last_seen_price integer     NOT NULL,
          created_at      timestamptz NOT NULL DEFAULT now(),
          updated_at      timestamptz NOT NULL DEFAULT now(),
          PRIMARY KEY (cart_id, product_id),
          CONSTRAINT cart_items_quantity_check CHECK (quantity BETWEEN 1 AND 99),
          CONSTRAINT cart_items_last_seen_price_check CHECK (last_seen_price >= 0)
        );
        -- Situation 4: the carts that contain a product.
        CREATE INDEX cart_items_product_id_idx ON cart_items (product_id);
        `,
        { transaction },
      ),
    );
  },

  async down(queryInterface) {
    await queryInterface.sequelize.query("DROP TABLE cart_items;");
  },
};
