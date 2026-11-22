// Cross-cutting middleware and error shapes, through HTTP (AUTH_DFA 8):
// requireAuth and requireRole [EXP-1], the CSRF layers [EXP-6], field rules [EXP-3],
// error responses [EXP-4] [EXP-5], /health, and the User model [SEQ-11] [SEQ-12] [SEQ-13].
const jwt = require("jsonwebtoken");
const { ConnectionError, ValidationError, ValidationErrorItem } = require("sequelize");
const request = require("supertest");

const { Resolver } = require("node:dns").promises;

const { createApp } = require("../../src/app");
const { authConfig } = require("../../src/config/auth");
const { env } = require("../../src/config/env");
const { Session, User, sequelize } = require("../../src/models");
const { signAccessToken } = require("../../src/shared/auth/access-token");
const { logger } = require("../../src/shared/logger");
const { createUser, fakeEmail } = require("../factories");
const { ACCESS, ORIGIN, anonymous, app, as, withCookies } = require("../helpers/api");
const { resetDatabase } = require("../helpers/db");
const { resetIpRateLimits } = require("../helpers/rate-limits");

const PASSWORD = "correct horse battery";
const base64url = (value) => Buffer.from(JSON.stringify(value)).toString("base64url");

describe("Security middleware and errors", () => {
  beforeEach(async () => {
    await resetDatabase();
    resetIpRateLimits();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe("requireAuth [EXP-1]", () => {
    let user;
    const me = (token) => withCookies(`${ACCESS}=${token}`).get("/auth/me");
    const claims = () => ({ sid: "00000000-0000-4000-8000-000000000000", ver: user.tokenVersion });
    const { algorithm, issuer, audience } = authConfig.jwt;

    beforeEach(async () => {
      user = await createUser();
    });

    it("accepts a valid token", async () => {
      expect((await me(signAccessToken(user, claims().sid))).status).to.equal(200);
    });

    it("401 UNAUTHENTICATED for a missing, tampered, expired, foreign-key or alg:none token", async () => {
      const valid = signAccessToken(user, claims().sid);
      const options = { algorithm, issuer, audience, subject: String(user.id) };
      const tokens = {
        tampered: `${valid.slice(0, -2)}${valid.endsWith("AA") ? "BB" : "AA"}`,
        expired: jwt.sign({ ...claims(), exp: Math.floor(Date.now() / 1000) - 10 }, env.auth.jwtSecret, options),
        "another secret": jwt.sign(claims(), "x".repeat(32), options),
        "another audience": jwt.sign(claims(), env.auth.jwtSecret, { ...options, audience: "someone-else" }),
        "alg: none": `${base64url({ alg: "none", typ: "JWT" })}.${base64url({
          ...claims(),
          sub: String(user.id),
          iss: issuer,
          aud: audience,
          exp: Math.floor(Date.now() / 1000) + 600,
        })}.`,
      };

      expect((await anonymous().get("/auth/me")).status).to.equal(401);
      for (const [kind, token] of Object.entries(tokens)) {
        const res = await me(token);
        expect(res.status, kind).to.equal(401);
        expect(res.body.error.code).to.equal("UNAUTHENTICATED");
      }
    });

    it("401 once token_version moves on (password changed, signed out everywhere)", async () => {
      const token = signAccessToken(user, claims().sid);
      await User.increment("tokenVersion", { where: { id: user.id } });
      expect((await me(token)).status).to.equal(401);
    });
  });

  describe("requireRole [EXP-1]", () => {
    it("ranks customer < staff < admin", async () => {
      const expected = { customer: 403, staff: 200, admin: 200 };
      for (const [role, status] of Object.entries(expected)) {
        const res = await as(await createUser({ role })).get("/staff/products");
        expect(res.status, role).to.equal(status);
      }
    });
  });

  describe("requireTrustedOrigin and requireJsonBody [EXP-6]", () => {
    // Raw Supertest, without the trusted Origin the api helper adds.
    const logout = () => request(app).post("/api/v1/auth/logout");
    const cookie = () => `${ACCESS}=anything`;

    it("an allowed Origin passes; an unknown one is 403 ORIGIN_NOT_ALLOWED", async () => {
      expect((await logout().set("Origin", ORIGIN)).status).to.equal(204);
      const res = await logout().set("Origin", "https://evil.example");
      expect(res.status).to.equal(403);
      expect(res.body.error.code).to.equal("ORIGIN_NOT_ALLOWED");
    });

    it("without Origin, Referer decides: ours passes, a foreign or broken one is 403", async () => {
      expect((await logout().set("Referer", `${ORIGIN}/account`)).status).to.equal(204);
      expect((await logout().set("Referer", "https://evil.example/page")).status).to.equal(403);
      expect((await logout().set("Referer", "not a url").set("Cookie", cookie())).status).to.equal(403);
    });

    it("neither header: 403 with a session cookie, allowed without one (curl, webhooks)", async () => {
      expect((await logout().set("Cookie", cookie())).status).to.equal(403);
      expect((await logout()).status).to.equal(204);
    });

    it("safe methods are never checked", async () => {
      expect((await request(app).get("/health").set("Origin", "https://evil.example")).status).to.equal(200);
    });

    it("415 for text/plain, urlencoded and multipart bodies outside the upload route; a bodyless POST passes", async () => {
      const post = () => anonymous().post("/auth/login");
      const bodies = [
        post().set("Content-Type", "text/plain").send("email=a"),
        post().type("form").send({ email: "a@example.com", password: PASSWORD }),
        post().field("email", "a@example.com"),
      ];
      for (const res of await Promise.all(bodies)) {
        expect(res.status).to.equal(415);
        expect(res.body.error.code).to.equal("UNSUPPORTED_MEDIA_TYPE");
      }
      expect((await anonymous().post("/auth/logout")).status).to.equal(204);
    });
  });

  describe("field rules [EXP-3]", () => {
    const register = (overrides) => {
      // Each call counts against the register limit (10 an hour from one address).
      resetIpRateLimits();
      return anonymous()
        .post("/auth/register")
        .send({ name: "Ana", email: fakeEmail(), password: PASSWORD, ...overrides });
    };
    const fieldsOf = (res) => res.body.error?.fields?.map((item) => item.field);

    it("400 on the field for arrays, objects, hidden characters, markup and over-long values", async () => {
      const cases = {
        "an array": { name: ["Ana"] },
        "an object": { name: { first: "Ana" } },
        "a number": { name: 42 },
        "a line break": { name: "Ana\nLopez" },
        "a zero-width space": { name: "Ana​Lopez" },
        "a right-to-left override": { name: "Ana‮Lopez" },
        markup: { name: "<script>alert(1)</script>" },
        "81 characters": { name: "a".repeat(81) },
        "only spaces": { name: "   " },
        "an email array": { email: ["a@example.com"] },
      };
      for (const [kind, overrides] of Object.entries(cases)) {
        const res = await register(overrides);
        expect(res.status, kind).to.equal(400);
        expect(fieldsOf(res), kind).to.deep.equal([Object.keys(overrides)[0]]);
      }
      expect(await User.count()).to.equal(0);
    });

    it("with EMAIL_DOMAIN_CHECK on, register refuses a domain that can't receive mail [TEST-4.2]", async () => {
      const resolveMx = vi.spyOn(Resolver.prototype, "resolveMx");
      env.auth.emailDomainCheck = true;
      try {
        resolveMx.mockRejectedValueOnce(Object.assign(new Error("queryMx ENOTFOUND"), { code: "ENOTFOUND" }));
        const typo = await register({ email: "ana@gmial.con" });
        expect(typo.status).to.equal(400);
        expect(typo.body.error.fields).to.deep.equal([
          { field: "email", message: "This email domain can't receive email. Check it for typos." },
        ]);

        resolveMx.mockResolvedValueOnce([{ exchange: "mx.mail.test", priority: 10 }]);
        expect((await register({ email: "ana@mail.test" })).status).to.equal(201);
      } finally {
        env.auth.emailDomainCheck = false;
      }
    });

    it("stores NFD input as NFC, trims, and accepts international names", async () => {
      const decomposed = await register({ name: "  Zoë " });
      expect(decomposed.status).to.equal(201);
      expect(decomposed.body.user.name).to.equal("Zoë");
      expect(decomposed.body.user.name).to.have.length(3);

      for (const name of ["Siobhán O'Connor-Ní Bhriain", "Łukasz Żółć", "李小龙", "José María de la Cruz"]) {
        const res = await register({ name });
        expect(res.status, name).to.equal(201);
        expect(res.body.user.name).to.equal(name);
      }
    });
  });

  describe("TRUST_PROXY", () => {
    const loginFrom = async (application, forwardedFor) => {
      const user = await createUser({ password: PASSWORD });
      await request(application)
        .post("/api/v1/auth/login")
        .set("Origin", ORIGIN)
        .set("X-Forwarded-For", forwardedFor)
        .send({ email: user.email, password: PASSWORD });
      return (await Session.findOne({ where: { userId: user.id } })).ip;
    };

    it("off (the default): a client can't choose its own IP with X-Forwarded-For", async () => {
      expect(await loginFrom(app, "203.0.113.7")).to.not.equal("203.0.113.7");
    });

    it("behind one proxy: the IP that proxy saw is recorded (and rate limited)", async () => {
      const trustProxy = env.trustProxy;
      env.trustProxy = 1;
      try {
        const proxied = createApp();
        // The client sent its own (spoofed) header; the proxy appended the real address.
        expect(await loginFrom(proxied, "198.51.100.1, 203.0.113.7")).to.equal("203.0.113.7");
      } finally {
        env.trustProxy = trustProxy;
      }
    });
  });

  describe("error responses [EXP-4] [EXP-5]", () => {
    it("404 NOT_FOUND for an unknown route, in the shared shape", async () => {
      const res = await anonymous().get("/nothing-here");
      expect(res.status).to.equal(404);
      expect(res.body).to.deep.equal({ error: { code: "NOT_FOUND", message: "No route for GET /api/v1/nothing-here" } });
    });

    it("413 PAYLOAD_TOO_LARGE above 100 kB", async () => {
      const res = await anonymous().post("/auth/login").send({ email: "a@example.com", password: "x".repeat(110_000) });
      expect(res.status).to.equal(413);
      expect(res.body.error.code).to.equal("PAYLOAD_TOO_LARGE");
    });

    it("500 INTERNAL with a request id and without the error's own message [TEST-4.2]", async () => {
      const user = await createUser();
      vi.spyOn(User, "findByPk").mockRejectedValueOnce(new Error("relation secret_table does not exist"));
      const logged = vi.spyOn(logger, "error").mockImplementation(() => {});

      const res = await as(user).get("/auth/me");

      expect(res.status).to.equal(500);
      expect(res.body.error).to.include({ code: "INTERNAL", message: "Something went wrong on our side." });
      expect(res.body.error.requestId).to.equal(res.headers["x-request-id"]);
      expect(JSON.stringify(res.body)).to.not.include("secret_table");
      expect(logged).toHaveBeenCalledOnce();
    });

    it("503 SERVICE_UNAVAILABLE when Postgres can't be reached [TEST-4.2]", async () => {
      const user = await createUser();
      vi.spyOn(User, "findByPk").mockRejectedValueOnce(new ConnectionError(new Error("connect ECONNREFUSED")));

      const res = await as(user).get("/auth/me");

      expect(res.status).to.equal(503);
      expect(res.body.error.code).to.equal("SERVICE_UNAVAILABLE");
    });

    it("400 VALIDATION_FAILED with fields when a model validator catches what a route missed", async () => {
      const user = await createUser();
      const error = new ValidationError("Validation error", [
        new ValidationErrorItem("Name is too long", "Validation error", "name", "x"),
      ]);
      vi.spyOn(User, "findByPk").mockRejectedValueOnce(error);

      const res = await as(user).get("/auth/me");

      expect(res.status).to.equal(400);
      expect(res.body.error.fields).to.deep.equal([{ field: "name", message: "Name is too long" }]);
    });
  });

  describe("GET /health", () => {
    it("200 ok with the database up", async () => {
      const res = await request(app).get("/health");
      expect(res.status).to.equal(200);
      expect(res.body).to.include({ status: "ok", database: "up" });
      expect(Number.isNaN(Date.parse(res.body.serverNow))).to.equal(false);
    });

    it("503 degraded when the database check fails [TEST-4.2]", async () => {
      vi.spyOn(sequelize, "authenticate").mockRejectedValueOnce(new Error("down"));
      const res = await request(app).get("/health");
      expect(res.status).to.equal(503);
      expect(res.body).to.include({ status: "degraded", database: "down" });
    });
  });

  describe("User model", () => {
    it("the email setter trims and lowercases [SEQ-12]", async () => {
      const user = await createUser({ email: "  Ana.Lopez@Example.COM " });
      expect(user.email).to.equal("ana.lopez@example.com");
    });

    it("beforeSave hashes only when the password changes [SEQ-13]", async () => {
      const user = await createUser({ password: PASSWORD });
      const { passwordHash } = await User.scope("withSecrets").findByPk(user.id);
      expect(passwordHash).to.match(/^\$argon2id\$/);

      await User.scope("withSecrets").findByPk(user.id).then((row) => row.update({ name: "Renamed" }));
      expect((await User.scope("withSecrets").findByPk(user.id)).passwordHash).to.equal(passwordHash);
    });

    it("bulkCreate skips the hook, so the CHECK refuses the row; raw SQL can't store uppercase either [SEQ-11]", async () => {
      let error = await User.bulkCreate([{ email: fakeEmail(), name: "Bulk", password: PASSWORD }]).catch((e) => e);
      expect(error.parent.constraint).to.equal("users_password_hash_check");

      error = await sequelize
        .query("INSERT INTO users (email, name, password_hash) VALUES ('Upper@Example.com', 'Raw', 'hash')")
        .catch((e) => e);
      expect(error.parent.constraint).to.equal("users_email_normalized_check");
    });
  });
});
