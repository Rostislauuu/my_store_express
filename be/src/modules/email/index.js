// Public API of the email module. Other modules only ever call enqueueEmail;
// the provider behind it (log now, SendGrid or SMTP in M8) is chosen by EMAIL_TRANSPORT.
const { enqueueEmail, flushOutbox, startOutboxPoller, stopOutboxPoller } = require("./outbox.service");

module.exports = { enqueueEmail, flushOutbox, startOutboxPoller, stopOutboxPoller };
