// [TEST-6.2] [AUTH] Stage A auth endpoints through HTTP (AUTH_DFA sections 3.1 to 3.6,
// 3.9 and 8): register, login, refresh, logout, me, change password, delete account.
// Sessions are real: each test signs in through POST /auth/login and keeps the cookies.
const argon2 = require("argon2");

const { authConfig } = require("../../src/config/auth");
const { AuditEvent, AuthToken, Session, User } = require("../../src/models");
const { createAuthToken, createUser, fakeEmail } = require("../factories");
const { anonymous, cookiesOf, session, withCookies, ACCESS, REFRESH } = require("../helpers/api");
const { resetDatabase } = require("../helpers/db");
const { queuedEmails } = require("../helpers/email");
const { resetIpRateLimits } = require("../helpers/rate-limits");

const PASSWORD = "correct horse battery";
const DAY_MS = 24 * 60 * 60 * 1000;

const signIn = async (email, password = PASSWORD) => {
  const res = await anonymous().post("/auth/login").send({ email, password });
  expect(res.status, JSON.stringify(res.body)).to.equal(200);
  return session(res);
};

const auditTypes = async (userId) =>
  (await AuditEvent.findAll({ where: { userId }, order: [["createdAt", "ASC"]] })).map((event) => event.type);

describe("Auth endpoints", () => {
  beforeEach(async () => {
    await resetDatabase();
    resetIpRateLimits();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  describe("POST /auth/register [AUTH] [EXP-3] [SET-7]", () => {
    const body = (overrides = {}) => ({ name: "Ana Lopez", email: fakeEmail(), password: PASSWORD, ...overrides });

    it("201: signs in with HttpOnly, SameSite=Strict cookies and returns no secrets", async () => {
      const details = body();
      const res = await anonymous().post("/auth/register").send(details);

      expect(res.status).to.equal(201);
      expect(Object.keys(res.body.user).sort()).to.deep.equal(
        ["createdAt", "email", "emailVerified", "id", "name", "role"].sort(),
      );
      expect(res.body.user).to.include({ email: details.email, name: "Ana Lopez", role: "customer", emailVerified: false });
      expect(res.body.user.id).to.be.a("number");
      expect(JSON.stringify(res.body)).to.not.include(PASSWORD);

      const cookies = cookiesOf(res);
      expect(cookies[ACCESS].attributes).to.include({
        httponly: true,
        samesite: "Strict",
        path: "/",
        "max-age": String(authConfig.accessTokenTtlSeconds),
      });
      expect(cookies[REFRESH].attributes).to.include({
        httponly: true,
        samesite: "Strict",
        path: "/api/v1/auth",
        "max-age": String(authConfig.refreshTokenTtlDays * 24 * 60 * 60),
      });

      // The new session works straight away.
      const me = await session(res).api.get("/auth/me");
      expect(me.status).to.equal(200);
      expect(me.body.user.email).to.equal(details.email);
    });

    it("queues the welcome and verification emails and records the registration", async () => {
      const details = body();
      const res = await anonymous().post("/auth/register").send(details);

      const emails = await queuedEmails({ toEmail: details.email });
      expect(emails.map((email) => email.template)).to.deep.equal(["welcome", "verify-email"]);
      expect(emails[1].data.url).to.match(/\/verify-email\?token=[A-Za-z0-9_-]{43}$/);
      expect(await auditTypes(res.body.user.id)).to.deep.equal(["registered"]);
      // Stored only as a hash.
      const token = new URL(emails[1].data.url).searchParams.get("token");
      expect(await AuthToken.count({ where: { tokenHash: token } })).to.equal(0);
    });

    it("400 on the field for each rule", async () => {
      const cases = [
        [body({ name: undefined }), "name"],
        [body({ email: "not-an-email" }), "email"],
        [body({ password: "short" }), "password"],
        [body({ email: "ana.lopez@example.com", password: "Ana.Lopez@example.com" }), "password"],
      ];
      for (const [details, field] of cases) {
        const res = await anonymous().post("/auth/register").send(details);
        expect(res.status, field).to.equal(400);
        expect(res.body.error.code).to.equal("VALIDATION_FAILED");
        expect(res.body.error.fields.map((item) => item.field)).to.deep.equal([field]);
      }
      expect(await User.count()).to.equal(0);
    });

    it("400 INVALID_JSON for a broken body", async () => {
      const res = await anonymous().post("/auth/register").set("Content-Type", "application/json").send('{"email":');
      expect(res.status).to.equal(400);
      expect(res.body).to.deep.equal({
        error: { code: "INVALID_JSON", message: "The request body isn't valid JSON." },
      });
    });

    it("409 EMAIL_TAKEN for an address already in use, whatever its case", async () => {
      await anonymous().post("/auth/register").send(body({ email: "ana@example.com" }));
      const res = await anonymous().post("/auth/register").send(body({ email: "Ana@Example.com" }));

      expect(res.status).to.equal(409);
      expect(res.body.error.code).to.equal("EMAIL_TAKEN");
      expect(res.body.error.fields).to.deep.equal([
        { field: "email", message: "An account with this email already exists." },
      ]);
    });

    it("two registrations racing for one email: one 201, one 409, one row [SEQ-12]", async () => {
      const details = body();
      const results = await Promise.all([
        anonymous().post("/auth/register").send(details),
        anonymous().post("/auth/register").send(details),
      ]);

      expect(results.map((res) => res.status).sort()).to.deep.equal([201, 409]);
      expect(await User.count({ where: { email: details.email } })).to.equal(1);
    });
  });

  describe("POST /auth/login [AUTH]", () => {
    let user;

    beforeEach(async () => {
      user = await createUser({ password: PASSWORD });
    });

    it("200: sets both cookies, records the time and the audit event", async () => {
      const res = await anonymous().post("/auth/login").send({ email: user.email, password: PASSWORD });

      expect(res.status).to.equal(200);
      expect(res.body.user).to.include({ id: Number(user.id), email: user.email });
      expect(Object.keys(cookiesOf(res)).sort()).to.deep.equal([ACCESS, REFRESH].sort());
      expect((await User.findByPk(user.id)).lastLoginAt).to.be.instanceOf(Date);
      expect(await auditTypes(user.id)).to.deep.equal(["login_succeeded"]);
    });

    it("accepts the email in any case and with spaces around it", async () => {
      const res = await anonymous().post("/auth/login").send({ email: `  ${user.email.toUpperCase()} `, password: PASSWORD });
      expect(res.status).to.equal(200);
    });

    it("401 bodies are identical for a wrong password and an unknown email", async () => {
      const wrongPassword = await anonymous().post("/auth/login").send({ email: user.email, password: "wrong password" });
      const unknownEmail = await anonymous().post("/auth/login").send({ email: fakeEmail(), password: PASSWORD });

      expect(wrongPassword.status).to.equal(401);
      expect(unknownEmail.status).to.equal(401);
      expect(wrongPassword.body).to.deep.equal(unknownEmail.body);
      expect(wrongPassword.body.error.code).to.equal("INVALID_CREDENTIALS");
      expect(cookiesOf(wrongPassword)).to.deep.equal({});
      expect(await auditTypes(user.id)).to.deep.equal(["login_failed"]);
    });

    it("401, not 500, when the stored hash isn't one Argon2 can read (an imported account)", async () => {
      // A bcrypt hash makes argon2.verify() return false; a non-PHC string makes it throw.
      for (const passwordHash of ["$2b$10$not-an-argon2-hash", "md5:5f4dcc3b5aa765d61d8327deb882cf99"]) {
        const imported = await createUser({ passwordHash });
        const res = await anonymous().post("/auth/login").send({ email: imported.email, password: PASSWORD });
        expect(res.status, passwordHash).to.equal(401);
        expect(res.body.error.code).to.equal("INVALID_CREDENTIALS");
      }
    });

    it("a hash made with older Argon2 parameters is replaced on the next login", async () => {
      const oldHash = await argon2.hash(PASSWORD, { type: argon2.argon2id, memoryCost: 4096, timeCost: 1, parallelism: 1 });
      const legacy = await createUser({ passwordHash: oldHash });

      const res = await anonymous().post("/auth/login").send({ email: legacy.email, password: PASSWORD });

      expect(res.status).to.equal(200);
      const { passwordHash } = await User.scope("withSecrets").findByPk(legacy.id);
      expect(passwordHash).to.not.equal(oldHash);
      const { memoryCost, timeCost } = authConfig.argon2;
      expect(passwordHash).to.include(`m=${memoryCost},t=${timeCost}`);
    });

    it("429 after 10 failed attempts for one email; successful logins don't count", async () => {
      const attempt = (password) => anonymous().post("/auth/login").send({ email: user.email, password });
      const statuses = [];
      for (let i = 0; i < 9; i += 1) statuses.push((await attempt("wrong password")).status);
      statuses.push((await attempt(PASSWORD)).status);
      statuses.push((await attempt("wrong password")).status);
      const blocked = await attempt(PASSWORD);

      expect(statuses).to.deep.equal([...Array(9).fill(401), 200, 401]);
      expect(blocked.status).to.equal(429);
      expect(blocked.body.error.code).to.equal("RATE_LIMITED");
      expect(Number(blocked.headers["retry-after"])).to.be.greaterThan(0);
      // Another email from the same address is unaffected.
      const other = await createUser({ password: PASSWORD });
      expect((await anonymous().post("/auth/login").send({ email: other.email, password: PASSWORD })).status).to.equal(200);
    });

    it("429 after 100 failed attempts from one IP across different emails (password spraying)", async () => {
      const { limit } = authConfig.rateLimits.loginIp;
      const statuses = new Set();
      for (let i = 0; i < limit; i += 1) {
        statuses.add((await anonymous().post("/auth/login").send({ email: fakeEmail(), password: "Spring2026!" })).status);
      }
      const blocked = await anonymous().post("/auth/login").send({ email: user.email, password: PASSWORD });

      expect([...statuses]).to.deep.equal([401]);
      expect(blocked.status).to.equal(429);
      expect(blocked.body.error.code).to.equal("RATE_LIMITED");
    });
  });

  describe("POST /auth/refresh [AUTH]", () => {
    let user;

    beforeEach(async () => {
      user = await createUser({ password: PASSWORD });
    });

    it("rotates: a new pair of cookies, and the session lasts longer", async () => {
      const browser = await signIn(user.email);
      const firstRefresh = browser.refresh();
      const { expiresAt: before } = await Session.findOne({ where: { userId: user.id } });

      const res = await browser.api.post("/auth/refresh");

      expect(res.status).to.equal(204);
      expect(Object.keys(cookiesOf(res)).sort()).to.deep.equal([ACCESS, REFRESH].sort());
      expect(browser.refresh()).to.not.equal(firstRefresh);
      const { expiresAt: after } = await Session.findOne({ where: { userId: user.id } });
      expect(after.getTime()).to.be.at.least(before.getTime());
      expect((await browser.api.get("/auth/me")).status).to.equal(200);
    });

    it("the token just rotated, within 10 seconds (another tab): an access token only", async () => {
      const browser = await signIn(user.email);
      const oldToken = browser.refresh();
      await browser.api.post("/auth/refresh");

      const res = await withCookies(`${REFRESH}=${oldToken}`).post("/auth/refresh");

      expect(res.status).to.equal(204);
      expect(Object.keys(cookiesOf(res))).to.deep.equal([ACCESS]);
    });

    it("the old token after the grace period: 401, the whole session revoked, reuse logged [TEST-4.2]", async () => {
      vi.useFakeTimers({ toFake: ["Date"], now: new Date() });
      const browser = await signIn(user.email);
      const stolen = browser.refresh();
      await browser.api.post("/auth/refresh");

      vi.setSystemTime(Date.now() + (authConfig.refreshReuseGraceSeconds + 1) * 1000);
      const attacker = await withCookies(`${REFRESH}=${stolen}`).post("/auth/refresh");

      expect(attacker.status).to.equal(401);
      // Both cookies are cleared, so fe stops retrying.
      expect(cookiesOf(attacker)[REFRESH].value).to.equal("");
      const revoked = await Session.findOne({ where: { userId: user.id } });
      expect(revoked.revokedReason).to.equal("reuse_detected");
      expect(await auditTypes(user.id)).to.include("refresh_reuse_detected");
      // The rightful holder's newer token stops working too.
      expect((await browser.api.post("/auth/refresh")).status).to.equal(401);
    });

    it("expires after 30 days without a refresh (sliding window) [TEST-4.2]", async () => {
      vi.useFakeTimers({ toFake: ["Date"], now: new Date() });
      const browser = await signIn(user.email);

      vi.setSystemTime(Date.now() + (authConfig.refreshTokenTtlDays + 1) * DAY_MS);

      expect((await browser.api.post("/auth/refresh")).status).to.equal(401);
    });

    it("expires after 90 days however often it's refreshed (absolute limit) [TEST-4.2]", async () => {
      vi.useFakeTimers({ toFake: ["Date"], now: new Date() });
      const browser = await signIn(user.email);

      // Day 29, 58 and 87: each refresh is inside the 30-day window.
      for (let i = 0; i < 3; i += 1) {
        vi.setSystemTime(Date.now() + 29 * DAY_MS);
        expect((await browser.api.post("/auth/refresh")).status, `refresh ${i + 1}`).to.equal(204);
      }
      // Day 91: inside the last window, but past the absolute limit.
      vi.setSystemTime(Date.now() + 4 * DAY_MS);
      expect((await browser.api.post("/auth/refresh")).status).to.equal(401);
    });

    it("401 without a cookie, with an unknown token, and for a deleted user", async () => {
      expect((await anonymous().post("/auth/refresh")).status).to.equal(401);
      expect((await withCookies(`${REFRESH}=${"x".repeat(43)}`).post("/auth/refresh")).status).to.equal(401);

      const browser = await signIn(user.email);
      // As DELETE /auth/account leaves it (a CHECK requires no hash on a deleted row).
      await User.update({ deletedAt: new Date(), passwordHash: null }, { where: { id: user.id } });
      expect((await browser.api.post("/auth/refresh")).status).to.equal(401);
    });
  });

  describe("POST /auth/logout [AUTH]", () => {
    let user;

    beforeEach(async () => {
      user = await createUser({ password: PASSWORD });
    });

    it("ends only the current session and clears both cookies", async () => {
      const laptop = await signIn(user.email);
      const phone = await signIn(user.email);

      const res = await laptop.api.post("/auth/logout");

      expect(res.status).to.equal(204);
      const cleared = cookiesOf(res);
      expect(cleared[ACCESS].value).to.equal("");
      expect(cleared[REFRESH].value).to.equal("");
      expect(cleared[REFRESH].attributes.path).to.equal("/api/v1/auth");
      expect((await withCookies(`${REFRESH}=${laptop.refresh()}`).post("/auth/refresh")).status).to.equal(401);
      expect((await phone.api.post("/auth/refresh")).status).to.equal(204);
      expect(await auditTypes(user.id)).to.include("logout");
    });

    it("204 without any cookie, and again after logging out", async () => {
      const browser = await signIn(user.email);
      await browser.api.post("/auth/logout");

      expect((await browser.api.post("/auth/logout")).status).to.equal(204);
      expect((await anonymous().post("/auth/logout")).status).to.equal(204);
    });

    it("finds the session from the refresh cookie when the access token is tampered with", async () => {
      const browser = await signIn(user.email);
      const res = await withCookies(`${ACCESS}=${browser.access()}x; ${REFRESH}=${browser.refresh()}`).post(
        "/auth/logout",
      );

      expect(res.status).to.equal(204);
      expect((await Session.findOne({ where: { userId: user.id } })).revokedReason).to.equal("logout");
    });
  });

  describe("GET /auth/me", () => {
    it("200 with the public user, 401 without a session", async () => {
      const user = await createUser({ password: PASSWORD, role: "staff" });
      const browser = await signIn(user.email);

      const res = await browser.api.get("/auth/me");
      expect(res.status).to.equal(200);
      expect(res.headers["cache-control"]).to.equal("no-store");
      expect(res.body.user).to.include({ id: Number(user.id), role: "staff", emailVerified: true });
      expect((await anonymous().get("/auth/me")).status).to.equal(401);
    });
  });

  describe("PUT /auth/password [AUTH]", () => {
    const NEW_PASSWORD = "a brand new passphrase";
    let user;

    beforeEach(async () => {
      user = await createUser({ password: PASSWORD });
    });

    it("200: this device stays signed in, every other session ends, the new password works", async () => {
      const laptop = await signIn(user.email);
      const phone = await signIn(user.email);

      const res = await laptop.api.put("/auth/password").send({ currentPassword: PASSWORD, newPassword: NEW_PASSWORD });

      expect(res.status).to.equal(200);
      expect(cookiesOf(res)[ACCESS].value).to.have.length.greaterThan(0);
      expect((await laptop.api.get("/auth/me")).status).to.equal(200);
      expect((await laptop.api.post("/auth/refresh")).status).to.equal(204);
      expect((await phone.api.get("/auth/me")).status).to.equal(401);
      expect((await phone.api.post("/auth/refresh")).status).to.equal(401);

      const login = (password) => anonymous().post("/auth/login").send({ email: user.email, password });
      expect((await login(NEW_PASSWORD)).status).to.equal(200);
      expect((await login(PASSWORD)).status).to.equal(401);
      expect((await queuedEmails({ toEmail: user.email })).map((email) => email.template)).to.deep.equal([
        "password-changed",
      ]);
    });

    it("400 CURRENT_PASSWORD_INCORRECT keeps the session (never a 401, which would sign fe out)", async () => {
      const browser = await signIn(user.email);
      const res = await browser.api.put("/auth/password").send({ currentPassword: "not it at all", newPassword: NEW_PASSWORD });

      expect(res.status).to.equal(400);
      expect(res.body.error).to.include({ code: "CURRENT_PASSWORD_INCORRECT" });
      expect(res.body.error.fields.map((item) => item.field)).to.deep.equal(["currentPassword"]);
      expect((await browser.api.get("/auth/me")).status).to.equal(200);
    });

    it("refuses the same password, and the account's email as the password", async () => {
      const browser = await signIn(user.email);
      for (const newPassword of [PASSWORD, user.email.toUpperCase()]) {
        const res = await browser.api.put("/auth/password").send({ currentPassword: PASSWORD, newPassword });
        expect(res.status, newPassword).to.equal(400);
        expect(res.body.error.fields.map((item) => item.field)).to.deep.equal(["newPassword"]);
      }
    });

    it("two changes at once: exactly one succeeds", async () => {
      const browser = await signIn(user.email);
      const change = (newPassword) => browser.api.put("/auth/password").send({ currentPassword: PASSWORD, newPassword });

      const results = await Promise.all([change("first new password"), change("second new password")]);

      expect(results.filter((res) => res.status === 200)).to.have.length(1);
    });
  });

  describe("DELETE /auth/account [AUTH]", () => {
    it("anonymizes the row, removes sessions and tokens, clears cookies, frees the email", async () => {
      const user = await createUser({ password: PASSWORD });
      await createAuthToken(user, "password_reset");
      const browser = await signIn(user.email);

      const res = await browser.api.delete("/auth/account").send({ password: PASSWORD });

      expect(res.status).to.equal(204);
      expect(cookiesOf(res)[ACCESS].value).to.equal("");
      const row = await User.unscoped().findByPk(user.id);
      expect(row).to.include({ email: `deleted-${user.id}@deleted.invalid`, name: "Deleted user", passwordHash: null });
      expect(row.deletedAt).to.be.instanceOf(Date);
      expect(await Session.count({ where: { userId: user.id } })).to.equal(0);
      expect(await AuthToken.count({ where: { userId: user.id } })).to.equal(0);
      expect((await queuedEmails({ toEmail: user.email })).map((email) => email.template)).to.deep.equal([
        "account-deleted",
      ]);

      const again = await anonymous().post("/auth/register").send({ name: "Ana", email: user.email, password: PASSWORD });
      expect(again.status).to.equal(201);
    });

    it("400 PASSWORD_INCORRECT for a wrong password, and the account stays", async () => {
      const user = await createUser({ password: PASSWORD });
      const browser = await signIn(user.email);

      const res = await browser.api.delete("/auth/account").send({ password: "wrong password" });

      expect(res.status).to.equal(400);
      expect(res.body.error.code).to.equal("PASSWORD_INCORRECT");
      expect((await browser.api.get("/auth/me")).status).to.equal(200);
    });

    it("409 LAST_ADMIN for the only admin; another admin can leave", async () => {
      const admin = await createUser({ password: PASSWORD, role: "admin" });
      const browser = await signIn(admin.email);

      const alone = await browser.api.delete("/auth/account").send({ password: PASSWORD });
      expect(alone.status).to.equal(409);
      expect(alone.body.error.code).to.equal("LAST_ADMIN");

      await createUser({ role: "admin" });
      expect((await browser.api.delete("/auth/account").send({ password: PASSWORD })).status).to.equal(204);
    });
  });
});
