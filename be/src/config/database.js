// Sequelize connection settings, keyed by NODE_ENV. Used by models/index.js at runtime
// and by sequelize-cli (see be/.sequelizerc) for migrations and seeders.
const { env } = require("./env");

const base = {
  dialect: "postgres",
  host: env.db.host,
  port: env.db.port,
  username: env.db.user,
  password: env.db.password,
  database: env.db.name,
  // DB_LOGGING=true prints every statement with its duration.
  logging: env.db.logging ? (sql, ms) => console.log(`[sql ${ms}ms] ${sql}`) : false,
  benchmark: env.db.logging,
  pool: { max: env.db.poolMax, min: 0, idle: 10_000, acquire: 30_000 },
  define: { underscored: true },
};

module.exports = {
  development: base,
  test: { ...base, database: `${env.db.name}_test` },
  production: base,
};
