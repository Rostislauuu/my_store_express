const { createLogTransport } = require("./log.transport");

/**
 * The contract every email provider implements. Nothing outside this folder
 * knows which provider is in use, so adding SendGrid or Mailjet in M8 means one
 * new file here and one new case below.
 *
 * @typedef {object} EmailMessage
 * @property {string} to
 * @property {string} from
 * @property {string} subject   Rendered by email.templates.js
 * @property {string} text      Rendered plain-text body
 * @property {string} html      Rendered HTML body
 * @property {string} template  Template name, for providers with their own templates
 * @property {object} data      Template data, for dynamic_template_data and similar
 * @property {string} outboxId  email_outbox.id: use as an idempotency key or custom arg,
 *                              so M8 webhook events can be matched back to the row
 *
 * @typedef {object} EmailTransport
 * @property {string} name
 * @property {(message: EmailMessage) => Promise<{ messageId: string }>} send
 *   Resolves with the provider's message id. Rejects on failure; set
 *   `error.permanent = true` when retrying can't help (bad address, rejected content),
 *   so the outbox marks the row failed instead of retrying.
 */

/** @returns {EmailTransport} */
function createTransport(name) {
  switch (name) {
    case "log":
      return createLogTransport();
    // M8: case "sendgrid": return createSendgridTransport({ apiKey: env.email.sendgridApiKey });
    // M8: case "smtp":     return createSmtpTransport({ url: env.email.smtpUrl });
    default:
      throw new Error(`Unknown EMAIL_TRANSPORT "${name}"`);
  }
}

module.exports = { createTransport };
