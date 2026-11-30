// `npm run email:test` (MAIL_DFA, MAIL-3): one email to an address you choose, queued with
// enqueueEmail and sent by the outbox flush, so it travels the same path as every real email
// and leaves an email_outbox row behind.
const { env } = require("../../config/env");
const { EmailOutbox } = require("../../models");

const { enqueueEmail, flushOutbox } = require("./outbox.service");

// Templates that need nothing but sample data. The one-time-link emails need a real token.
const SAMPLES = {
  welcome: (name) => ({ name }),
  "cart-changed": (name) => ({
    name,
    items: [
      { name: "Desk lamp", message: "No longer sold. It's still in your cart: remove it to check out." },
      { name: "Mug", message: "No longer sold. It's still in your cart: remove it to check out." },
    ],
    cartUrl: `${env.feUrl}/cart`,
  }),
};

const TEST_TEMPLATES = Object.keys(SAMPLES);

/**
 * @returns {Promise<{ row: object, flushed: { sent: number, failed: number } }>} the row after the
 *   flush: status sent (with Mailjet's message id) or pending/failed (with last_error)
 */
async function sendTestEmail({ to, template = "welcome", name = "there" }) {
  if (!/^[^\s@]+@[^\s@]+$/.test(to ?? "")) throw new Error("Give the address to send to: npm run email:test -w be -- you@example.com");
  if (!SAMPLES[template]) throw new Error(`--template must be one of: ${TEST_TEMPLATES.join(", ")}`);

  const queued = await enqueueEmail({ to, template, data: SAMPLES[template](name) });
  // Sends every due row, this one included.
  const flushed = await flushOutbox();
  const row = await EmailOutbox.findByPk(queued.id);
  return { row, flushed };
}

module.exports = { sendTestEmail, TEST_TEMPLATES, SAMPLES };
