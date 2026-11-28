// npm run job -w be -- <name>. Loads the root .env through the npm script, like dev.
const { assertCronConfig } = require("../src/config/cron");
const { runJobCommand } = require("../src/jobs/cli");
const { sequelize } = require("../src/models");
const { closeRedis } = require("../src/shared/redis");

async function main() {
  assertCronConfig();
  let code;
  try {
    code = await runJobCommand(process.argv[2]);
  } catch (error) {
    console.error(error.message || error);
    code = 1;
  }
  await Promise.all([sequelize.close(), closeRedis()]);
  process.exit(code);
}

main();
