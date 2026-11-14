module.exports = {
  async up(queryInterface) {
    await queryInterface.sequelize.transaction((transaction) =>
      queryInterface.sequelize.query(
        `
        CREATE TABLE audit_events (
          id            uuid         PRIMARY KEY DEFAULT gen_random_uuid(),
          type          varchar(48)  NOT NULL,
          -- SET NULL: the log outlives the user row.
          user_id       bigint       REFERENCES users (id) ON DELETE SET NULL,
          actor_user_id bigint       REFERENCES users (id) ON DELETE SET NULL,
          ip            inet,
          user_agent    varchar(512),
          metadata      jsonb        NOT NULL DEFAULT '{}',
          created_at    timestamptz  NOT NULL DEFAULT now()
        );
        CREATE INDEX audit_events_user_id_created_at_idx ON audit_events (user_id, created_at);
        `,
        { transaction },
      ),
    );
  },

  async down(queryInterface) {
    await queryInterface.sequelize.query("DROP TABLE audit_events;");
  },
};
