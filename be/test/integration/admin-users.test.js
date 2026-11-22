// [TEST-6.2] [AUTH] /admin/users (AUTH_DFA 3.10 and 8): listing with search, filter
// and pagination, and role changes with the last-admin rule.
const { AuditEvent, User } = require("../../src/models");
const { createUser, createUsers } = require("../factories");
const { anonymous, as } = require("../helpers/api");
const { resetDatabase } = require("../helpers/db");

describe("Admin users", () => {
  let admin;

  beforeEach(async () => {
    await resetDatabase();
    admin = await createUser({ role: "admin" });
  });

  describe("GET /admin/users", () => {
    it("only admins: 401 anonymous, 403 for customer and staff", async () => {
      expect((await anonymous().get("/admin/users")).status).to.equal(401);
      for (const role of ["customer", "staff"]) {
        const res = await as(await createUser({ role })).get("/admin/users");
        expect(res.status, role).to.equal(403);
        expect(res.body.error.code).to.equal("FORBIDDEN");
      }
    });

    it("newest first, ids as JSON numbers, no secrets, deleted accounts left out", async () => {
      const older = await createUser({ name: "Older", createdAt: new Date(Date.now() - 60_000) });
      await createUser({ deletedAt: new Date(), passwordHash: null, email: "gone@deleted.invalid" });

      const res = await as(admin).get("/admin/users");

      expect(res.status).to.equal(200);
      expect(res.headers["cache-control"]).to.equal("no-store");
      expect(res.body).to.include({ page: 1, pageSize: 20, total: 2 });
      expect(res.body.items.map((user) => user.id)).to.deep.equal([Number(admin.id), Number(older.id)]);
      expect(Object.keys(res.body.items[0]).sort()).to.deep.equal(
        ["createdAt", "email", "emailVerified", "id", "lastLoginAt", "name", "role"].sort(),
      );
    });

    it("filters by role and searches email and name, ignoring case", async () => {
      const staff = await createUser({ role: "staff", name: "Marta Kowalska" });
      await createUser({ name: "Someone Else" });

      const byRole = await as(admin).get("/admin/users?role=staff");
      expect(byRole.body.items.map((user) => user.id)).to.deep.equal([Number(staff.id)]);

      const byName = await as(admin).get("/admin/users?search=KOWAL");
      expect(byName.body.items.map((user) => user.id)).to.deep.equal([Number(staff.id)]);

      const byEmail = await as(admin).get(`/admin/users?search=${encodeURIComponent(staff.email.slice(0, 6))}`);
      expect(byEmail.body.items.map((user) => user.id)).to.include(Number(staff.id));
    });

    it("a search for % or _ means those characters, not a LIKE pattern", async () => {
      await createUser({ name: "Discount 50% off" });
      await createUser({ name: "Discount 500 off" });

      const res = await as(admin).get(`/admin/users?search=${encodeURIComponent("50%")}`);

      expect(res.body.items.map((user) => user.name)).to.deep.equal(["Discount 50% off"]);
    });

    it("pages through the list with page and pageSize", async () => {
      await createUsers(4);
      const page = (n) => as(admin).get(`/admin/users?page=${n}&pageSize=2`);

      const [first, second, third, beyond] = await Promise.all([page(1), page(2), page(3), page(4)]);

      expect([first, second, third, beyond].map((res) => res.body.items.length)).to.deep.equal([2, 2, 1, 0]);
      expect(first.body.total).to.equal(5);
      const ids = [first, second, third].flatMap((res) => res.body.items.map((user) => user.id));
      expect(new Set(ids).size).to.equal(5);
    });

    it("400 for bad query parameters, repeated ones included [EXP-3]", async () => {
      for (const query of ["role=owner", "page=0", "pageSize=101", "page=1&page=2", "search=a&search=b"]) {
        const res = await as(admin).get(`/admin/users?${query}`);
        expect(res.status, query).to.equal(400);
        expect(res.body.error.code).to.equal("VALIDATION_FAILED");
      }
    });
  });

  describe("PATCH /admin/users/:id/role", () => {
    it("200: changes the role, records who did it, and the target feels it on the next request", async () => {
      const target = await createUser({ role: "staff" });
      const targetApi = as(target);
      expect((await targetApi.get("/staff/products")).status).to.equal(200);

      const res = await as(admin).patch(`/admin/users/${target.id}/role`).send({ role: "customer" });

      expect(res.status).to.equal(200);
      expect(res.body.user).to.include({ id: Number(target.id), role: "customer" });
      // Same token as before: roles are read from the row on every request.
      expect((await targetApi.get("/staff/products")).status).to.equal(403);
      const audit = await AuditEvent.findOne({ where: { type: "role_changed", userId: target.id } });
      expect(Number(audit.actorUserId)).to.equal(Number(admin.id));
      expect(audit.metadata).to.deep.equal({ from: "staff", to: "customer" });
    });

    it("the same role again is a 200 that changes and records nothing", async () => {
      const target = await createUser({ role: "staff" });
      const res = await as(admin).patch(`/admin/users/${target.id}/role`).send({ role: "staff" });

      expect(res.status).to.equal(200);
      expect(await AuditEvent.count({ where: { type: "role_changed" } })).to.equal(0);
    });

    it("409 CANNOT_CHANGE_OWN_ROLE", async () => {
      const res = await as(admin).patch(`/admin/users/${admin.id}/role`).send({ role: "customer" });
      expect(res.status).to.equal(409);
      expect(res.body.error.code).to.equal("CANNOT_CHANGE_OWN_ROLE");
    });

    it("two admins demoting each other at once: one stays an admin", async () => {
      const other = await createUser({ role: "admin" });

      const results = await Promise.all([
        as(admin).patch(`/admin/users/${other.id}/role`).send({ role: "customer" }),
        as(other).patch(`/admin/users/${admin.id}/role`).send({ role: "customer" }),
      ]);

      const statuses = results.map((res) => res.status);
      expect(statuses).to.include(200);
      // The loser either finds itself already demoted (403) or sees one admin left (409).
      expect(statuses.filter((status) => status !== 200)).to.have.length(1);
      expect([403, 409]).to.include(statuses.find((status) => status !== 200));
      expect(await User.count({ where: { role: "admin" } })).to.equal(1);
    });

    it("404 for a malformed or unknown id; 400 for an unknown role", async () => {
      for (const id of ["abc", "0", "-1", "9223372036854775808", "999999"]) {
        const res = await as(admin).patch(`/admin/users/${id}/role`).send({ role: "staff" });
        expect(res.status, id).to.equal(404);
      }
      const target = await createUser();
      const res = await as(admin).patch(`/admin/users/${target.id}/role`).send({ role: "owner" });
      expect(res.status).to.equal(400);
      expect(res.body.error.fields.map((item) => item.field)).to.deep.equal(["role"]);
    });
  });
});
