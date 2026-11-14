const crypto = require("node:crypto");

const { logger } = require("../../../shared/logger");

// Development transport: prints the email instead of sending it, so links from
// verify, reset and change-email flows can be clicked straight from the API log.
function createLogTransport() {
  return {
    name: "log",
    async send(message) {
      const messageId = `log-${crypto.randomUUID()}`;
      logger.info(
        [
          `email ${messageId}`,
          `  to:       ${message.to}`,
          `  from:     ${message.from}`,
          `  template: ${message.template}`,
          `  subject:  ${message.subject}`,
          ...message.text.split("\n").map((line) => `  | ${line}`),
        ].join("\n"),
      );
      return { messageId };
    },
  };
}

module.exports = { createLogTransport };
