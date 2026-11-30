// [MAIL-1] [AUTH] No value from .env reaches a log line, whatever object is logged: the
// logger hides the secrets env.js holds, and the shapes they take inside an HTTP client's
// error (an Authorization header, a session JWT, a password in a connection URL).
const { env } = require("../../src/config/env");
// test/setup.js silences the shared logger's info and warn, so these tests build their own.
const { createLogger, redact } = require("../../src/shared/logger");

const logger = createLogger();

const { apiKey, secretKey } = env.email.mailjet;

function printed(spy) {
  return spy.mock.calls.map((args) => args.join(" ")).join("\n");
}

describe("Logger redaction", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("[MAIL-1] a Mailjet SDK error keeps its message but loses the key, the secret and the Authorization header", () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const sdkError = new Error("Unsuccessful: Status Code: 401 Message: API key authentication/authorization failure");
    sdkError.config = {
      auth: { username: apiKey, password: secretKey },
      headers: { Authorization: `Basic ${Buffer.from(`${apiKey}:${secretKey}`).toString("base64")}` },
    };

    logger.error("email outbox flush failed", sdkError);

    const line = printed(error);
    expect(line).to.include("API key authentication/authorization failure");
    expect(line).to.include("Basic [redacted]");
    expect(line).not.to.include(apiKey);
    expect(line).not.to.include(secretKey);
    expect(line).not.to.include(Buffer.from(`${apiKey}:${secretKey}`).toString("base64"));
  });

  it("[AUTH] the JWT secret and a session token never print", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const token = "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMiIsInJvbGUiOiJjdXN0b21lciJ9.c2lnbmF0dXJlLXNpZ25hdHVyZQ";

    logger.warn(`signing with ${env.auth.jwtSecret}`, { cookie: `access_token=${token}` });

    const line = printed(warn);
    expect(line).not.to.include(env.auth.jwtSecret);
    expect(line).not.to.include(token);
    expect(line).to.include("access_token=[redacted]");
  });

  it("a password inside a connection URL is hidden and the host stays", () => {
    expect(redact("Redis at redis://default:s3cr3t-pass@cache.internal:6379 is down")).to.equal(
      "Redis at redis://default:[redacted]@cache.internal:6379 is down",
    );
  });

  it("ordinary lines are unchanged: links with one-time tokens, short local defaults, ports", () => {
    const text = "my_store reachable at localhost:5432, http://localhost:3000/verify-email?token=Zm9vYmFyYmF6cXV4Zm9vYmFyYmF6cXV4Zm9vYmFyYmF6cXU";
    expect(redact(text)).to.equal(text);
  });

  it("a string meta is printed as it is, anything else through util.inspect", () => {
    const info = vi.spyOn(console, "log").mockImplementation(() => {});

    logger.info("plain", "detail");
    logger.info("object", { id: 7 });

    expect(info.mock.calls[0][0]).to.match(/ info plain detail$/);
    expect(info.mock.calls[1][0]).to.match(/ info object \{ id: 7 \}$/);
  });
});
