// npm run email:test -w be -- you@example.com [--template welcome|cart-changed] [--name Ana]
//
// MAIL-3: sends one email through the configured EMAIL_TRANSPORT (mailjet sends for real;
// log prints it) and prints the outbox row it left. Loads the root .env through the npm script.
const { parseArgs } = require("node:util");

const { emailEnvProblems, env } = require("../src/config/env");
const { sequelize } = require("../src/models");
const { sendTestEmail } = require("../src/modules/email");

async function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: { template: { type: "string", default: "welcome" }, name: { type: "string", default: "there" } },
  });
  const problems = emailEnvProblems();
  if (problems.length > 0) throw new Error(problems.join("\n"));

  console.log(`Sending "${values.template}" to ${positionals[0]} through EMAIL_TRANSPORT=${env.email.transport}…`);
  const { row, flushed } = await sendTestEmail({ to: positionals[0], template: values.template, name: values.name });
  console.log(
    JSON.stringify(
      {
        outboxId: Number(row.id),
        status: row.status,
        provider: row.provider,
        providerMessageId: row.providerMessageId,
        lastError: row.lastError,
      },
      null,
      2,
    ),
  );
  if (flushed.sent + flushed.failed > 1) console.log(`(The flush also handled ${flushed.sent + flushed.failed - 1} other due email(s).)`);
  return row.status === "sent" ? 0 : 1;
}

main()
  .catch((error) => {
    console.error(error.message || error);
    return 1;
  })
  .then(async (code) => {
    await sequelize.close();
    process.exit(code);
  });
