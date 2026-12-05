// [TEST-6.2] [AUTH] Stage B, everything that proves ownership of an inbox (AUTH_DFA 3.7,
// 3.8 and 8): verify, resend, forgot, reset, change email, confirm. Tokens are read
// from the queued email, as the user would click them.
const { AuditEvent, AuthToken, User } = require("../../src/models");
const { createAuthToken, createUser, fakeEmail } = require("../factories");
const { anonymous, as, cookiesOf, session } = require("../helpers/api");
const { resetDatabase } = require("../helpers/db");
const { queuedEmails, tokenFromEmail } = require("../helpers/email");
const { resetIpRateLimits } = require("../helpers/rate-limits");

const PASSWORD = "correct horse battery";

const signIn = async (email, password = PASSWORD) =>
  session(await anonymous().post("/auth/login").send({ email, password }));

describe("Auth email flows", () => {
  beforeEach(async () => {
    await resetDatabase();
    resetIpRateLimits();
  });

  describe("POST /auth/email/verify/resend", () => {
    it("202: a new link, and the older one stops working", async () => {
      const user = await createUser({ emailVerifiedAt: null });
      const { token: older } = await createAuthToken(user, "email_verify");

      const res = await as(user).post("/auth/email/verify/resend");

      expect(res.status).to.equal(202);
      expect(res.body.message).to.be.a("string");
      const fresh = await tokenFromEmail(user.email, "verify-email");
      expect(fresh).to.not.equal(older);
      expect((await anonymous().post("/auth/email/verify").send({ token: older })).status).to.equal(400);
      expect((await anonymous().post("/auth/email/verify").send({ token: fresh })).status).to.equal(204);
    });

    it("409 EMAIL_ALREADY_VERIFIED, and 401 without a session", async () => {
      const verified = await createUser();
      const res = await as(verified).post("/auth/email/verify/resend");
      expect(res.status).to.equal(409);
      expect(res.body.error.code).to.equal("EMAIL_ALREADY_VERIFIED");
      expect((await anonymous().post("/auth/email/verify/resend")).status).to.equal(401);
    });
  });

  describe("POST /auth/email/verify", () => {
    it("204 marks the email verified, once: the same link again is 400 TOKEN_INVALID", async () => {
      const user = await createUser({ emailVerifiedAt: null });
      const { token } = await createAuthToken(user, "email_verify");

      const first = await anonymous().post("/auth/email/verify").send({ token });
      const second = await anonymous().post("/auth/email/verify").send({ token });

      expect(first.status).to.equal(204);
      expect((await User.findByPk(user.id)).emailVerifiedAt).to.be.instanceOf(Date);
      expect(second.status).to.equal(400);
      expect(second.body.error.code).to.equal("TOKEN_INVALID");
      expect(await AuditEvent.count({ where: { userId: user.id, type: "email_verified" } })).to.equal(1);
    });

    it("400 for an expired token, a token for another purpose, and a malformed one", async () => {
      const user = await createUser({ emailVerifiedAt: null });
      const { token: expired } = await createAuthToken(user, "email_verify", { expiresInMinutes: -1 });
      const { token: resetToken } = await createAuthToken(user, "password_reset");

      for (const token of [expired, resetToken]) {
        const res = await anonymous().post("/auth/email/verify").send({ token });
        expect(res.status).to.equal(400);
        expect(res.body.error.code).to.equal("TOKEN_INVALID");
      }
      const malformed = await anonymous().post("/auth/email/verify").send({ token: "short" });
      expect(malformed.status).to.equal(400);
      expect((await User.findByPk(user.id)).emailVerifiedAt).to.equal(null);
    });
  });

  describe("POST /auth/password/forgot", () => {
    it("202 with the same body for a known and an unknown email; only the known one gets mail", async () => {
      const user = await createUser({ password: PASSWORD });

      const known = await anonymous().post("/auth/password/forgot").send({ email: user.email });
      const unknown = await anonymous().post("/auth/password/forgot").send({ email: fakeEmail() });

      expect(known.status).to.equal(202);
      expect(unknown.status).to.equal(202);
      expect(known.body).to.deep.equal(unknown.body);
      const emails = await queuedEmails();
      expect(emails.map((email) => [email.to, email.template])).to.deep.equal([[user.email, "password-reset"]]);
      expect(emails[0].data.url).to.include("/reset-password?token=");
    });

    it("429 after 5 requests for one email in an hour", async () => {
      const user = await createUser();
      const statuses = [];
      for (let i = 0; i < 6; i += 1) {
        statuses.push((await anonymous().post("/auth/password/forgot").send({ email: user.email })).status);
      }
      expect(statuses).to.deep.equal([202, 202, 202, 202, 202, 429]);
    });

    it("429 after 20 requests from one IP across different emails", async () => {
      const statuses = [];
      for (let i = 0; i < 21; i += 1) {
        statuses.push((await anonymous().post("/auth/password/forgot").send({ email: fakeEmail() })).status);
      }
      expect(statuses).to.deep.equal([...Array(20).fill(202), 429]);
    });
  });

  describe("POST /auth/password/reset", () => {
    const NEW_PASSWORD = "a brand new passphrase";

    it("204: ends every session, verifies the email, and the new password works", async () => {
      const user = await createUser({ password: PASSWORD, emailVerifiedAt: null });
      const browser = await signIn(user.email);
      await anonymous().post("/auth/password/forgot").send({ email: user.email });
      const token = await tokenFromEmail(user.email, "password-reset");

      const res = await anonymous().post("/auth/password/reset").send({ token, newPassword: NEW_PASSWORD });

      expect(res.status).to.equal(204);
      expect(cookiesOf(res)).to.have.property("my_store_access");
      expect((await browser.api.get("/auth/me")).status).to.equal(401);
      expect((await browser.api.post("/auth/refresh")).status).to.equal(401);
      const login = (password) => anonymous().post("/auth/login").send({ email: user.email, password });
      expect((await login(NEW_PASSWORD)).status).to.equal(200);
      expect((await login(PASSWORD)).status).to.equal(401);
      expect((await User.findByPk(user.id)).emailVerifiedAt).to.be.instanceOf(Date);
      expect((await queuedEmails({ toEmail: user.email })).map((email) => email.template)).to.include("password-changed");
    });

    it("the link works once", async () => {
      const user = await createUser({ password: PASSWORD });
      const { token } = await createAuthToken(user, "password_reset");

      await anonymous().post("/auth/password/reset").send({ token, newPassword: NEW_PASSWORD });
      const again = await anonymous().post("/auth/password/reset").send({ token, newPassword: "yet another password" });

      expect(again.status).to.equal(400);
      expect(again.body.error.code).to.equal("TOKEN_INVALID");
    });

    it("400 on newPassword when it's the account's email, and the token stays usable", async () => {
      const user = await createUser({ password: PASSWORD });
      const { token, row } = await createAuthToken(user, "password_reset");

      const res = await anonymous().post("/auth/password/reset").send({ token, newPassword: user.email });

      expect(res.status).to.equal(400);
      expect(res.body.error.fields.map((item) => item.field)).to.deep.equal(["newPassword"]);
      // The transaction rolled back, consuming included.
      expect((await AuthToken.findByPk(row.id)).consumedAt).to.equal(null);
    });
  });

  describe("POST /auth/email/change and /auth/email/change/confirm", () => {
    let user;
    let newEmail;

    beforeEach(async () => {
      user = await createUser({ password: PASSWORD });
      newEmail = fakeEmail();
    });

    it("202 writes to both addresses; confirming switches the email and tells the old one", async () => {
      const res = await as(user).post("/auth/email/change").send({ newEmail, password: PASSWORD });

      expect(res.status).to.equal(202);
      const sent = (await queuedEmails()).map((email) => [email.to, email.template]);
      expect(sent).to.deep.equal([
        [newEmail, "email-change-confirm"],
        [user.email, "email-change-requested"],
      ]);

      const token = await tokenFromEmail(newEmail, "email-change-confirm");
      const confirm = await anonymous().post("/auth/email/change/confirm").send({ token });

      expect(confirm.status).to.equal(204);
      const changed = await User.findByPk(user.id);
      expect(changed.email).to.equal(newEmail);
      expect(changed.emailVerifiedAt).to.be.instanceOf(Date);
      expect((await queuedEmails({ toEmail: user.email })).map((email) => email.template)).to.include("email-changed");
    });

    it("a verify link sent to the old address can't verify the new one", async () => {
      const unverified = await createUser({ password: PASSWORD, emailVerifiedAt: null });
      const { token: verifyOld } = await createAuthToken(unverified, "email_verify");
      await as(unverified).post("/auth/email/change").send({ newEmail, password: PASSWORD });
      const token = await tokenFromEmail(newEmail, "email-change-confirm");
      await anonymous().post("/auth/email/change/confirm").send({ token });

      expect((await anonymous().post("/auth/email/verify").send({ token: verifyOld })).status).to.equal(400);
    });

    // Someone with the old password asks to move the account to their own inbox. The owner
    // notices (email-change-requested) and resets or changes the password: that link must die.
    const expectChangeCancelled = async (token) => {
      const confirm = await anonymous().post("/auth/email/change/confirm").send({ token });
      expect(confirm.status).to.equal(400);
      expect(confirm.body.error.code).to.equal("TOKEN_INVALID");
      expect((await User.findByPk(user.id)).email).to.equal(user.email);
    };

    it("a password reset cancels a pending email change", async () => {
      await as(user).post("/auth/email/change").send({ newEmail, password: PASSWORD });
      const changeToken = await tokenFromEmail(newEmail, "email-change-confirm");
      const { token } = await createAuthToken(user, "password_reset");

      const reset = await anonymous().post("/auth/password/reset").send({ token, newPassword: "a brand new passphrase" });

      expect(reset.status).to.equal(204);
      await expectChangeCancelled(changeToken);
    });

    it("a password change cancels a pending email change", async () => {
      await as(user).post("/auth/email/change").send({ newEmail, password: PASSWORD });
      const changeToken = await tokenFromEmail(newEmail, "email-change-confirm");

      const change = await as(user)
        .put("/auth/password")
        .send({ currentPassword: PASSWORD, newPassword: "a brand new passphrase" });

      expect(change.status).to.equal(200);
      await expectChangeCancelled(changeToken);
    });

    it("confirming the change cancels reset links sent to the old address", async () => {
      const { token: resetOld } = await createAuthToken(user, "password_reset");
      await as(user).post("/auth/email/change").send({ newEmail, password: PASSWORD });
      const token = await tokenFromEmail(newEmail, "email-change-confirm");
      await anonymous().post("/auth/email/change/confirm").send({ token });

      const reset = await anonymous().post("/auth/password/reset").send({ token: resetOld, newPassword: "a brand new passphrase" });
      expect(reset.status).to.equal(400);
      expect(reset.body.error.code).to.equal("TOKEN_INVALID");
    });

    it("400 for a wrong password and for the current email; 409 EMAIL_TAKEN on newEmail", async () => {
      const taken = await createUser();
      const cases = [
        [{ newEmail, password: "wrong password" }, 400, "PASSWORD_INCORRECT", "password"],
        [{ newEmail: user.email.toUpperCase(), password: PASSWORD }, 400, "VALIDATION_FAILED", "newEmail"],
        [{ newEmail: taken.email, password: PASSWORD }, 409, "EMAIL_TAKEN", "newEmail"],
      ];
      for (const [body, status, code, field] of cases) {
        const res = await as(user).post("/auth/email/change").send(body);
        expect(res.status, code).to.equal(status);
        expect(res.body.error.code).to.equal(code);
        expect(res.body.error.fields.map((item) => item.field)).to.deep.equal([field]);
      }
      expect(await queuedEmails()).to.deep.equal([]);
    });

    it("409 EMAIL_TAKEN at confirm when someone registered the address meanwhile", async () => {
      await as(user).post("/auth/email/change").send({ newEmail, password: PASSWORD });
      const token = await tokenFromEmail(newEmail, "email-change-confirm");
      await createUser({ email: newEmail });

      const res = await anonymous().post("/auth/email/change/confirm").send({ token });

      expect(res.status).to.equal(409);
      expect(res.body.error.code).to.equal("EMAIL_TAKEN");
      expect((await User.findByPk(user.id)).email).to.equal(user.email);
    });
  });
});
