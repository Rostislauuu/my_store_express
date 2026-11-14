module.exports = {
  async up(queryInterface) {
    await queryInterface.sequelize.transaction((transaction) =>
      queryInterface.sequelize.query(
        `
        CREATE TABLE auth_tokens (
          id          uuid         PRIMARY KEY DEFAULT gen_random_uuid(),
          user_id     bigint       NOT NULL REFERENCES users (id) ON DELETE CASCADE,
          purpose     varchar(32)  NOT NULL,
          token_hash  char(64)     NOT NULL,
          new_email   varchar(254),
          expires_at  timestamptz  NOT NULL,
          consumed_at timestamptz,
          created_at  timestamptz  NOT NULL DEFAULT now(),
          CONSTRAINT auth_tokens_token_hash_key UNIQUE (token_hash),
          CONSTRAINT auth_tokens_purpose_check CHECK (purpose IN ('email_verify', 'password_reset', 'email_change')),
          CONSTRAINT auth_tokens_new_email_check CHECK ((purpose = 'email_change') = (new_email IS NOT NULL))
        );
        -- Issuing a token consumes the user's older unused ones of the same purpose.
        CREATE INDEX auth_tokens_user_id_purpose_open_idx ON auth_tokens (user_id, purpose) WHERE consumed_at IS NULL;
        `,
        { transaction },
      ),
    );
  },

  async down(queryInterface) {
    await queryInterface.sequelize.query("DROP TABLE auth_tokens;");
  },
};
