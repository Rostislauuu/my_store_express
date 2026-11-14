// One Sequelize instance, one file per model, associations wired in one place (SEQ-3).
// Tables come from migrations in be/db/migrations. Never call sequelize.sync().
const { Sequelize } = require("sequelize");

const databaseConfig = require("../config/database");
const { env } = require("../config/env");

const config = databaseConfig[env.nodeEnv] ?? databaseConfig.development;
const sequelize = new Sequelize(config.database, config.username, config.password, config);

const models = {
  User: require("./user")(sequelize),
  Session: require("./session")(sequelize),
  AuthToken: require("./auth-token")(sequelize),
  AuditEvent: require("./audit-event")(sequelize),
  EmailOutbox: require("./email-outbox")(sequelize),
};

for (const model of Object.values(models)) {
  model.associate?.(models);
}

module.exports = { sequelize, Sequelize, ...models };
