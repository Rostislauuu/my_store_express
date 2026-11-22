// A checkout hold. Confirmed reservations are the order record, so users can't be
// hard-deleted from under them (accounts are anonymized instead).
module.exports = {
  async up(queryInterface) {
    await queryInterface.sequelize.transaction((transaction) =>
      queryInterface.sequelize.query(
        `
        CREATE TABLE reservations (
          id           uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
          user_id      bigint      NOT NULL REFERENCES users (id) ON DELETE RESTRICT,
          status       varchar(16) NOT NULL DEFAULT 'pending',
          expires_at   timestamptz NOT NULL,
          confirmed_at timestamptz,
          created_at   timestamptz NOT NULL DEFAULT now(),
          updated_at   timestamptz NOT NULL DEFAULT now(),
          CONSTRAINT reservations_status_check CHECK (status IN ('pending', 'confirmed', 'expired', 'released')),
          CONSTRAINT reservations_confirmed_at_check CHECK ((status = 'confirmed') = (confirmed_at IS NOT NULL))
        );
        -- One live hold per customer: the backstop for a double-clicked checkout.
        CREATE UNIQUE INDEX reservations_one_pending_per_user_idx ON reservations (user_id) WHERE status = 'pending';
        -- The sweep's query.
        CREATE INDEX reservations_pending_expires_at_idx ON reservations (expires_at) WHERE status = 'pending';
        -- Order history and account deletion.
        CREATE INDEX reservations_user_id_idx ON reservations (user_id);
        `,
        { transaction },
      ),
    );
  },

  async down(queryInterface) {
    await queryInterface.sequelize.query("DROP TABLE reservations;");
  },
};
