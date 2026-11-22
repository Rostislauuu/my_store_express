// Reads the emails a test queued. The outbox poller is off in tests (EMAIL_OUTBOX_POLL_MS=0),
// so rows stay pending and one-time links are still in their data.
const { EmailOutbox } = require("../../src/models");

/** Every queued email, oldest first, as { to, template, data }. */
async function queuedEmails(where = {}) {
  const rows = await EmailOutbox.findAll({ where, order: [["id", "ASC"]] });
  return rows.map((row) => ({ to: row.toEmail, template: row.template, data: row.data, status: row.status }));
}

/** The one-time token from the newest email of this template sent to this address. */
async function tokenFromEmail(to, template) {
  const row = await EmailOutbox.findOne({ where: { toEmail: to, template }, order: [["id", "DESC"]] });
  if (!row) throw new Error(`No ${template} email to ${to}`);
  return new URL(row.data.url).searchParams.get("token");
}

module.exports = { queuedEmails, tokenFromEmail };
