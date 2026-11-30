// Every email the app sends, by name. Each template turns its data into
// { subject, text, html }. The outbox stores only the name and the data, so:
// - the log transport (now) prints the rendered text;
// - an SMTP transport (MAIL-5) sends the rendered subject, text and html;
// - the Mailjet transport sends welcome and cart-changed by Mailjet template id, with the
//   data as Variables, when their ids are set (MAIL_DFA); everything else as rendered.
//
// secretFields are wiped from email_outbox.data once the email is sent, because
// they contain one-time links that the database must not keep (AUTH_DFA: tokens
// are stored only as hashes).

const escapeHtml = (value) =>
  String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");

function layout(paragraphs, action) {
  const body = paragraphs.map((text) => `<p>${escapeHtml(text)}</p>`).join("\n");
  const button = action
    ? `<p><a href="${escapeHtml(action.url)}">${escapeHtml(action.label)}</a></p>`
    : "";
  return `<!doctype html><html><body style="font-family: sans-serif; line-height: 1.5">${body}\n${button}</body></html>`;
}

function textWith(paragraphs, action) {
  return [...paragraphs, ...(action ? [`${action.label}: ${action.url}`] : [])].join("\n\n");
}

// Builds a template from a function returning { subject, paragraphs, action? }.
function define(build, { secretFields = [] } = {}) {
  return {
    secretFields,
    render(data) {
      const { subject, paragraphs, action } = build(data);
      return { subject, text: textWith(paragraphs, action), html: layout(paragraphs, action) };
    },
  };
}

const greeting = (data) => `Hi ${data.name},`;

const templates = {
  welcome: define((data) => ({
    subject: "Welcome to my_store",
    paragraphs: [greeting(data), "Your account is ready. Happy shopping!"],
  })),

  "verify-email": define(
    (data) => ({
      subject: "Verify your email",
      paragraphs: [greeting(data), "Confirm this is your email address. The link works for 24 hours."],
      action: { label: "Verify email", url: data.url },
    }),
    { secretFields: ["url"] },
  ),

  "password-reset": define(
    (data) => ({
      subject: "Reset your password",
      paragraphs: [
        greeting(data),
        "Someone asked to reset your password. The link works for 1 hour.",
        "If it wasn't you, ignore this email. Your password stays the same.",
      ],
      action: { label: "Reset password", url: data.url },
    }),
    { secretFields: ["url"] },
  ),

  "password-changed": define((data) => ({
    subject: "Your password was changed",
    paragraphs: [
      greeting(data),
      "Your password was just changed, and you were signed out on your other devices.",
      "If this wasn't you, reset your password straight away.",
    ],
  })),

  "email-change-confirm": define(
    (data) => ({
      subject: "Confirm your new email",
      paragraphs: [greeting(data), "Confirm this address to make it your sign-in email. The link works for 1 hour."],
      action: { label: "Confirm email", url: data.url },
    }),
    { secretFields: ["url"] },
  ),

  "email-change-requested": define((data) => ({
    subject: "Your email is about to change",
    paragraphs: [
      greeting(data),
      `Someone asked to change your sign-in email to ${data.newEmail}. It changes once the link sent there is opened.`,
      "If this wasn't you, change your password straight away.",
    ],
  })),

  "email-changed": define((data) => ({
    subject: "Your email was changed",
    paragraphs: [
      greeting(data),
      `Your sign-in email is now ${data.newEmail}. This address won't get account emails any more.`,
    ],
  })),

  // MAIL-6. items: [{ name, message }], one per changed cart line.
  "cart-changed": define((data) => ({
    subject: data.items.length === 1 ? `${data.items[0].name} in your cart changed` : "Items in your cart changed",
    paragraphs: [
      greeting(data),
      ...data.items.map((item) => `${item.name}: ${item.message}`),
      "A checkout you already started isn't affected.",
    ],
    action: { label: "Open your cart", url: data.cartUrl },
  })),

  "account-deleted": define((data) => ({
    subject: "Your account was deleted",
    paragraphs: [greeting(data), "Your my_store account was deleted. Thanks for shopping with us."],
  })),
};

function getTemplate(name) {
  const template = templates[name];
  if (!template) throw new Error(`Unknown email template: ${name}`);
  return template;
}

const TEMPLATE_NAMES = Object.keys(templates);

module.exports = { getTemplate, TEMPLATE_NAMES };
