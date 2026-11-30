// [TEST-3.1] [TEST-4.2] The transport factory and the development log transport. The
// outbox tests replace the transport with a stub, so without this file the real one
// would show 0% covered (COV-9).
const { createTransport } = require("../../src/modules/email/transports");
const { logger } = require("../../src/shared/logger");

describe("Email transports", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('EMAIL_TRANSPORT "log" prints the email, links included, and returns a message id', async () => {
    const info = vi.spyOn(logger, "info").mockImplementation(() => {});
    const transport = createTransport("log");

    const { messageId } = await transport.send({
      to: "ana@example.com",
      from: "shop@example.com",
      subject: "Verify your email",
      text: "Hi Ana,\nhttp://localhost:3000/verify-email?token=abc",
      html: "<p>Hi Ana</p>",
      template: "verify-email",
      data: {},
      outboxId: "1",
    });

    expect(transport.name).to.equal("log");
    expect(messageId).to.match(/^log-[0-9a-f-]{36}$/);
    const printed = info.mock.calls[0][0];
    expect(printed).to.include(`email ${messageId}`);
    expect(printed).to.include("to:       ana@example.com");
    expect(printed).to.include("  | http://localhost:3000/verify-email?token=abc");
  });

  it('EMAIL_TRANSPORT "mailjet" builds the Mailjet transport from the env [MAIL-2]', () => {
    expect(createTransport("mailjet").name).to.equal("mailjet");
  });

  it("an unknown transport name fails at start-up, not on the first email", () => {
    expect(() => createTransport("pigeon")).to.throw('Unknown EMAIL_TRANSPORT "pigeon"');
  });
});
