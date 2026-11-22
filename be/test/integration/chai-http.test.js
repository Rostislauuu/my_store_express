// [TEST-6.3] The same endpoints through Chai-HTTP, next to Supertest, for comparison.
// Every other API test uses Supertest (test/helpers/api.js).
//
// | | Supertest | Chai-HTTP |
// |---|---|---|
// | Start a request | request(app).post(path) | request.execute(app).post(path) |
// | Assertions | its own .expect(200), or plain expect on res | Chai plugin: expect(res).to.have.status(200), .to.have.header(name, value), .to.have.cookie(name) |
// | Agent with cookies | request.agent(app) | request.agent(app) |
// | Under the hood | superagent | superagent |
//
// chai-http 5 is ESM-only, so this CommonJS file loads it with import(). Vitest's global
// chai is the one its expect is built on, so the plugin's assertions work on expect.
const { authConfig } = require("../../src/config/auth");
const { createUser } = require("../factories");
const { ORIGIN, app } = require("../helpers/api");
const { resetDatabase } = require("../helpers/db");

const PASSWORD = "correct horse battery";
const ACCESS = authConfig.cookies.access.name;

describe("Chai-HTTP [TEST-6.3]", () => {
  let request;

  beforeAll(async () => {
    const chaiHttp = await import("chai-http");
    chai.use(chaiHttp.default);
    request = chaiHttp.request;
  });

  beforeEach(async () => {
    await resetDatabase();
  });

  it("GET /health: status and headers", async () => {
    const res = await request.execute(app).get("/health");

    expect(res).to.have.status(200);
    expect(res).to.have.header("content-type", /application\/json/);
    expect(res).to.have.header("x-request-id");
    expect(res.body).to.include({ status: "ok" });
  });

  it("POST /auth/login: a session cookie on success, none on a wrong password", async () => {
    const user = await createUser({ password: PASSWORD });
    const login = (password) =>
      request.execute(app).post("/api/v1/auth/login").set("Origin", ORIGIN).send({ email: user.email, password });

    const ok = await login(PASSWORD);
    expect(ok).to.have.status(200);
    expect(ok).to.have.cookie(ACCESS);

    const wrong = await login("wrong password");
    expect(wrong).to.have.status(401);
    expect(wrong).to.not.have.cookie(ACCESS);
    expect(wrong.body.error.code).to.equal("INVALID_CREDENTIALS");
  });

  it("an agent keeps the cookie between requests, as a browser would", async () => {
    const user = await createUser({ password: PASSWORD });
    const agent = request.agent(app);

    await agent.post("/api/v1/auth/login").set("Origin", ORIGIN).send({ email: user.email, password: PASSWORD });
    const me = await agent.get("/api/v1/auth/me");
    agent.close();

    expect(me).to.have.status(200);
    expect(me.body.user.email).to.equal(user.email);
  });
});
