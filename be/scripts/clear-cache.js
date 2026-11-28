// npm run cache:clear -w be: makes every cached catalog entry unreachable (REDIS_DFA 4.5),
// after seeding or changing products with SQL by hand, which don't invalidate on their own.
const { invalidateCatalog } = require("../src/modules/catalog");
const { sequelize } = require("../src/models");
const { closeRedis } = require("../src/shared/redis");

async function main() {
  const moved = await invalidateCatalog();
  console.log(moved ? "Catalog cache cleared." : "Couldn't reach Redis: entries expire on their TTL.");
  await Promise.all([sequelize.close(), closeRedis()]);
  process.exit(moved ? 0 : 1);
}

main();
