// [MAIL-2] [MAIL-3] [MAIL-4] [MAIL-6] [TEST-9] Sending through Mailjet (MAIL_DFA): the
// transport's request, how each answer is treated, and the outbox and the test command
// on top of it. Nock answers for api.mailjet.com, so no test reaches Mailjet.
const nock = require("nock").default;

const { env, emailEnvProblems } = require("../../src/config/env");

// The transport is created on the outbox's first send, from env at that moment, so this file
// switches to Mailjet before anything sends. cart-changed has a template id; welcome doesn't.
env.email.transport = "mailjet";
env.email.mailjet.templates["cart-changed"] = "4242";

const { EmailOutbox } = require("../../src/models");
const { flushOutbox, sendTestEmail } = require("../../src/modules/email");
const { createMailjetTransport, parseAddress } = require("../../src/modules/email/transports/mailjet.transport");
const { logger } = require("../../src/shared/logger");
const { fakeEmail } = require("../factories");
const { anonymous } = require("../helpers/api");
const { resetDatabase } = require("../helpers/db");

const MAILJET = "https://api.mailjet.com";
const UUID = "1ab23cd4-e567-8901-f234-56789abcdef0";
const PASSWORD = "correct horse battery";
// Outbox tests need a domain that isn't reserved; Nock still answers for Mailjet.
const ANA = "ana@my-store.dev";

const accepted = (to = "ana@example.com") => ({
  Messages: [{ Status: "success", To: [{ Email: to, MessageUUID: UUID, MessageID: 288230376151711744 }] }],
});
const refused = (status, message) => ({
  Messages: [{ Status: "error", Errors: [{ ErrorCode: "mj-0013", StatusCode: status, ErrorMessage: message }] }],
});

/** Intercepts one send and keeps the request body and Authorization header it carried. */
function interceptSend(status = 200, reply = accepted()) {
  const seen = {};
  nock(MAILJET, {
    reqheaders: {
      authorization: (value) => {
        seen.authorization = value;
        return true;
      },
    },
  })
    .post("/v3.1/send", (body) => {
      seen.body = body;
      return true;
    })
    .reply(status, reply);
  return seen;
}

const MESSAGE = {
  to: "ana@example.com",
  from: "my_store <hello@my-store.test>",
  subject: "Welcome to my_store",
  text: "Hi Ana,",
  html: "<p>Hi Ana,</p>",
  template: "welcome",
  data: { name: "Ana" },
  outboxId: "17",
};

const transport = (options = {}) =>
  createMailjetTransport({ apiKey: "key-123", secretKey: "secret-456", ...options });

describe("Mailjet", () => {
  beforeAll(() => {
    nock.disableNetConnect();
    // Supertest's own server on loopback.
    nock.enableNetConnect(/(127\.0\.0\.1|localhost)/);
  });

  afterEach(() => {
    nock.cleanAll();
    vi.restoreAllMocks();
  });

  afterAll(() => {
    nock.enableNetConnect();
  });

  describe("the transport [MAIL-2] [TEST-9]", () => {
    it("sends one v3.1 message with the sender, CustomID and tracking off, and returns the MessageUUID", async () => {
      const seen = interceptSend();

      const { messageId } = await transport().send(MESSAGE);

      expect(messageId).to.equal(UUID);
      expect(seen.authorization).to.equal(`Basic ${Buffer.from("key-123:secret-456").toString("base64")}`);
      expect(seen.body).to.deep.equal({
        SandboxMode: false,
        Messages: [
          {
            From: { Email: "hello@my-store.test", Name: "my_store" },
            To: [{ Email: "ana@example.com" }],
            CustomID: "17",
            TrackClicks: "disabled",
            TrackOpens: "disabled",
            Subject: "Welcome to my_store",
            TextPart: "Hi Ana,",
            HTMLPart: "<p>Hi Ana,</p>",
          },
        ],
      });
    });

    it("sends a template with a Mailjet id by id, with its data as Variables [MAIL-6]", async () => {
      const seen = interceptSend();
      const data = { name: "Ana", items: [{ name: "Desk lamp", message: "No longer sold." }], cartUrl: "http://x/cart" };

      await transport({ templates: { "cart-changed": "4242" } }).send({ ...MESSAGE, template: "cart-changed", data });

      const [message] = seen.body.Messages;
      expect(message).to.include({ TemplateID: 4242, TemplateLanguage: true, Subject: "Welcome to my_store" });
      expect(message.TemplateErrorReporting).to.deep.equal({ Email: "hello@my-store.test", Name: "my_store" });
      expect(message.Variables).to.deep.equal(data);
      expect(message).to.not.have.any.keys("TextPart", "HTMLPart");
    });

    it("asks Mailjet not to deliver in sandbox mode", async () => {
      const seen = interceptSend();

      await transport({ sandbox: true }).send(MESSAGE);

      expect(seen.body.SandboxMode).to.equal(true);
    });

    it("400 (a bad address) is permanent, and says what Mailjet said", async () => {
      interceptSend(400, refused(400, '"ana@example" is an invalid email address.'));

      const error = await transport()
        .send(MESSAGE)
        .catch((caught) => caught);

      expect(error.permanent).to.equal(true);
      expect(error.message).to.equal('Mailjet answered 400: mj-0013: "ana@example" is an invalid email address.');
    });

    for (const status of [401, 403, 429, 500, 503]) {
      it(`${status} is retried`, async () => {
        interceptSend(status, status === 401 ? { ErrorMessage: "API key authentication/authorization failure" } : refused(status, "Try later"));

        const error = await transport()
          .send(MESSAGE)
          .catch((caught) => caught);

        expect(error.permanent).to.equal(false);
        expect(error.statusCode).to.equal(status);
        expect(error.message).to.match(new RegExp(`^Mailjet answered ${status}: `));
      });
    }

    it("a timeout is retried", async () => {
      nock(MAILJET).post("/v3.1/send").delay(500).reply(200, accepted());

      const error = await transport({ timeoutMs: 50 })
        .send(MESSAGE)
        .catch((caught) => caught);

      expect(error.permanent).to.equal(false);
      // Nock reports its simulated delay as an aborted stream; a real one says "timeout".
      expect(error.message).to.match(/^Mailjet unreachable: /);
      expect(error.statusCode).to.equal(null);
    });

    it("a 200 that isn't a success is permanent", async () => {
      interceptSend(200, { Messages: [{ Status: "error", Errors: [{ ErrorCode: "mj-0003", ErrorMessage: "Missing To" }] }] });

      const error = await transport()
        .send(MESSAGE)
        .catch((caught) => caught);

      expect(error.permanent).to.equal(true);
      expect(error.message).to.equal("Mailjet didn't accept the email: mj-0003: Missing To");
    });

    it("reads a sender with or without a name", () => {
      expect(parseAddress("hello@my-store.test")).to.deep.equal({ Email: "hello@my-store.test" });
      expect(parseAddress('"My Store" <hello@my-store.test>')).to.deep.equal({ Email: "hello@my-store.test", Name: "My Store" });
    });
  });

  describe("through the outbox [MAIL-4] [TEST-9]", () => {
    beforeEach(async () => {
      await resetDatabase();
    });

    it("a registration's welcome email is sent through Mailjet and the row records its id", async () => {
      // A deliverable-looking domain: the factories' @example.com is reserved, and the outbox
      // refuses reserved domains for a transport that reaches real inboxes.
      const email = fakeEmail().replace(/@example\.com$/, "@my-store.dev");
      // A registration queues two emails in one transaction (welcome and verify-email), so
      // they're due at the same instant and the flush may send them in either order.
      const sends = [];
      nock(MAILJET)
        .post("/v3.1/send", (body) => sends.push(body) > 0)
        .times(2)
        .reply(200, accepted(email));

      const res = await anonymous().post("/auth/register").send({ name: "Ana Lopez", email, password: PASSWORD });
      const result = await flushOutbox();

      expect(res.status).to.equal(201);
      expect(result).to.deep.equal({ sent: 2, failed: 0 });
      const subjects = sends.map((body) => body.Messages[0].Subject).sort();
      expect(subjects).to.deep.equal(["Verify your email", "Welcome to my_store"]);
      const welcome = sends.find((body) => body.Messages[0].Subject === "Welcome to my_store").Messages[0];
      const row = await EmailOutbox.findOne({ where: { toEmail: email, template: "welcome" } });
      expect(row).to.include({ template: "welcome", status: "sent", provider: "mailjet", providerMessageId: UUID, attempts: 1 });
      expect(welcome).to.include({ CustomID: String(row.id) });
      expect(welcome.To).to.deep.equal([{ Email: email }]);
    });

    it("a reserved domain (a seed or test address) fails at once and never reaches Mailjet", async () => {
      vi.spyOn(logger, "warn").mockImplementation(() => {});
      // No interceptor: a request would fail as "unreachable" and stay pending, not fail.
      const rows = [];
      for (const to of ["customer1@my-store.local", "ana@example.com", "bob@shop.test"]) {
        rows.push((await sendTestEmail({ to })).row);
      }

      for (const row of rows) {
        expect(row).to.include({ status: "failed", attempts: 1, provider: "mailjet", providerMessageId: null });
        expect(row.lastError).to.match(/^Not sent: \S+ is a reserved domain that can't receive email/);
      }
      expect(rows[0].lastError).to.include("my-store.local");
    });

    it("a 400 fails the row at once, with Mailjet's reason", async () => {
      vi.spyOn(logger, "warn").mockImplementation(() => {});
      interceptSend(400, refused(400, "invalid email address"));

      const { row } = await sendTestEmail({ to: ANA });

      expect(row).to.include({ status: "failed", attempts: 1, provider: "mailjet" });
      expect(row.lastError).to.equal("Mailjet answered 400: mj-0013: invalid email address");
    });

    it("a 500 leaves the row pending, due again after the backoff", async () => {
      vi.spyOn(logger, "warn").mockImplementation(() => {});
      interceptSend(500, refused(500, "Internal error"));

      const { row } = await sendTestEmail({ to: ANA });

      expect(row).to.include({ status: "pending", attempts: 1 });
      expect(row.nextAttemptAt.getTime()).to.be.greaterThan(Date.now() + 30_000);
    });
  });

  describe("npm run email:test [MAIL-3]", () => {
    beforeEach(async () => {
      await resetDatabase();
    });

    it("queues one welcome email, flushes it, and returns the sent row", async () => {
      const seen = interceptSend();

      const { row, flushed } = await sendTestEmail({ to: ANA, name: "Ana" });

      expect(flushed).to.deep.equal({ sent: 1, failed: 0 });
      expect(row).to.include({ toEmail: ANA, template: "welcome", status: "sent", providerMessageId: UUID });
      expect(seen.body.Messages[0].TextPart).to.include("Hi Ana,");
    });

    it("sends cart-changed by its Mailjet template id, with sample items [MAIL-6]", async () => {
      const seen = interceptSend();

      await sendTestEmail({ to: ANA, template: "cart-changed", name: "Ana" });

      const [message] = seen.body.Messages;
      expect(message.TemplateID).to.equal(4242);
      expect(message.Variables.name).to.equal("Ana");
      expect(message.Variables.items.map((item) => item.name)).to.deep.equal(["Desk lamp", "Mug"]);
    });

    it("refuses a missing address and an unknown template", async () => {
      await expect(sendTestEmail({ to: undefined })).rejects.toThrow("Give the address to send to");
      await expect(sendTestEmail({ to: ANA, template: "password-reset" })).rejects.toThrow(
        "--template must be one of: welcome, cart-changed",
      );
      expect(await EmailOutbox.count()).to.equal(0);
    });
  });

  describe("configuration [MAIL-2]", () => {
    const original = structuredClone({ transport: env.email.transport, mailjet: env.email.mailjet });

    afterEach(() => {
      env.email.transport = original.transport;
      Object.assign(env.email.mailjet, structuredClone(original.mailjet));
    });

    it("mailjet needs a key and a secret, and numeric template ids", () => {
      env.email.mailjet.apiKey = "";
      env.email.mailjet.templates.welcome = "abc";

      expect(emailEnvProblems()).to.deep.equal([
        "EMAIL_TRANSPORT=mailjet needs MAILJET_API_KEY and MAILJET_SECRET_KEY (Mailjet → API Key Management).",
        'The Mailjet template id for "welcome" must be a number, not "abc".',
      ]);
    });

    it("accepts log and a complete mailjet setup, and refuses a transport that doesn't exist", () => {
      expect(emailEnvProblems()).to.deep.equal([]);
      env.email.transport = "log";
      expect(emailEnvProblems()).to.deep.equal([]);
      env.email.transport = "smtp";
      expect(emailEnvProblems()).to.deep.equal(['EMAIL_TRANSPORT="smtp" isn\'t available yet. Use one of: log, mailjet.']);
    });

    it("production refuses log, which would print reset links to the log", () => {
      const { isProduction } = env;
      env.email.transport = "log";
      env.isProduction = true;
      try {
        expect(emailEnvProblems()).to.deep.equal([
          "EMAIL_TRANSPORT=log prints password-reset links to the log, so production can't use it.",
        ]);
      } finally {
        env.isProduction = isProduction;
      }
    });
  });
});
