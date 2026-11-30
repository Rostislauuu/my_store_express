// Public API of the email module. Other modules only ever call enqueueEmail;
// the provider behind it (log or Mailjet, MAIL_DFA) is chosen by EMAIL_TRANSPORT.
// sendTestEmail is for `npm run email:test` (MAIL-3).
const { enqueueEmail, flushOutbox, startOutboxPoller, stopOutboxPoller } = require("./outbox.service");
const { sendTestEmail, TEST_TEMPLATES } = require("./test-email.service");

module.exports = { enqueueEmail, flushOutbox, startOutboxPoller, stopOutboxPoller, sendTestEmail, TEST_TEMPLATES };
