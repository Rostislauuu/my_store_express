// The Mailjet transport (MAIL_DFA, MAIL-2): the official SDK (node-mailjet) and the Send API
// v3.1. The outbox calls send() outside any transaction and retries anything not permanent.
const Mailjet = require("node-mailjet");

const REQUEST_TIMEOUT_MS = 10_000;

// "my_store <hello@example.com>" → { Email, Name }. A bare address has no name.
function parseAddress(value) {
  const match = /^\s*(.*?)\s*<([^<>\s]+)>\s*$/.exec(value);
  return match ? { Email: match[2], ...(match[1] && { Name: match[1].replace(/^"|"$/g, "") }) } : { Email: value.trim() };
}

/**
 * The v3.1 message for one outbox row. Tracking is off on every message: click tracking
 * would rewrite the one-time verify and reset links through Mailjet's servers. A template
 * with a Mailjet id is sent by id with its data as Variables (MAIL-4, MAIL-6); every other
 * one, or one whose id isn't configured, as the content email.templates.js rendered.
 */
function toMailjetMessage(message, templates) {
  const base = {
    From: parseAddress(message.from),
    To: [{ Email: message.to }],
    CustomID: message.outboxId,
    TrackClicks: "disabled",
    TrackOpens: "disabled",
  };
  const templateId = templates[message.template];
  if (templateId) {
    return {
      ...base,
      TemplateID: Number(templateId),
      TemplateLanguage: true,
      // A template Mailjet can't render (a variable it can't resolve) isn't delivered; this
      // emails the reason to the sender address instead of failing silently.
      TemplateErrorReporting: base.From,
      // Mailjet's own subject unless the template leaves it empty.
      Subject: message.subject,
      Variables: message.data,
    };
  }
  return { ...base, Subject: message.subject, TextPart: message.text, HTMLPart: message.html };
}

// What Mailjet said, in one line for the outbox's last_error.
function describe(body) {
  const errors = body?.Messages?.flatMap((entry) => entry.Errors ?? []) ?? [];
  if (errors.length > 0) {
    return errors.map((error) => `${error.ErrorCode ?? error.StatusCode}: ${error.ErrorMessage}`).join("; ");
  }
  return body?.ErrorMessage ?? null;
}

/**
 * Mailjet's errors, split the way the outbox needs (MAIL_DFA): 400 (a bad address or
 * payload) can't succeed later, so it's permanent. 401 and 403 (wrong keys) are retried,
 * because fixing the keys within the outbox's backoff still delivers the email. 429, 5xx
 * and network failures are retried.
 */
function toSendError(error) {
  const status = error.statusCode ?? error.response?.status ?? null;
  const detail = describe(error.response?.data) ?? error.message;
  const sendError = new Error(status ? `Mailjet answered ${status}: ${detail}` : `Mailjet unreachable: ${detail}`);
  sendError.statusCode = status;
  sendError.permanent = status === 400;
  return sendError;
}

/**
 * @param {{ apiKey: string, secretKey: string, templates?: Record<string, string>, sandbox?: boolean, timeoutMs?: number }} options
 * @returns {import("./index").EmailTransport}
 */
function createMailjetTransport({ apiKey, secretKey, templates = {}, sandbox = false, timeoutMs = REQUEST_TIMEOUT_MS }) {
  const client = new Mailjet({ apiKey, apiSecret: secretKey, options: { timeout: timeoutMs } });

  return {
    name: "mailjet",
    deliversToInboxes: true,
    async send(message) {
      let body;
      try {
        ({ body } = await client
          .post("send", { version: "v3.1" })
          .request({ SandboxMode: sandbox, Messages: [toMailjetMessage(message, templates)] }));
      } catch (error) {
        throw toSendError(error);
      }
      const [result] = body?.Messages ?? [];
      // MessageUUID, not MessageID: Mailjet's numeric ids are near 2^58, past what a JS number
      // holds exactly, so JSON.parse rounds them. Webhook events carry the same UUID as
      // Message_GUID, which is how MAIL-7 matches an event to its outbox row.
      const messageId = result?.To?.[0]?.MessageUUID;
      if (result?.Status !== "success" || !messageId) {
        const error = new Error(`Mailjet didn't accept the email: ${describe(body) ?? JSON.stringify(body)}`);
        error.permanent = true;
        throw error;
      }
      return { messageId };
    },
  };
}

module.exports = { createMailjetTransport, toMailjetMessage, parseAddress };
