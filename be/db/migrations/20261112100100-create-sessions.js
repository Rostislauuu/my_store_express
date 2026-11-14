module.exports = {
  async up(queryInterface) {
    await queryInterface.sequelize.transaction((transaction) =>
      queryInterface.sequelize.query(
        `
        CREATE TABLE sessions (
          id                  uuid         PRIMARY KEY DEFAULT gen_random_uuid(),
          user_id             bigint       NOT NULL REFERENCES users (id) ON DELETE CASCADE,
          refresh_token_hash  char(64)     NOT NULL,
          previous_token_hash char(64),
          rotated_at          timestamptz,
          expires_at          timestamptz  NOT NULL,
          absolute_expires_at timestamptz  NOT NULL,
          last_used_at        timestamptz  NOT NULL,
          user_agent          varchar(512),
          ip                  inet,
          revoked_at          timestamptz,
          revoked_reason      varchar(32),
          created_at          timestamptz  NOT NULL DEFAULT now(),
          CONSTRAINT sessions_refresh_token_hash_key UNIQUE (refresh_token_hash)
        );
        -- Reuse detection looks a token up by its previous hash.
        CREATE INDEX sessions_previous_token_hash_idx ON sessions (previous_token_hash);
        -- "Revoke every other session" only touches live ones.
        CREATE INDEX sessions_user_id_active_idx ON sessions (user_id) WHERE revoked_at IS NULL;
        `,
        { transaction },
      ),
    );
  },

  async down(queryInterface) {
    await queryInterface.sequelize.query("DROP TABLE sessions;");
  },
};
