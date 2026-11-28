// [EXP-9] [PG-5] [REDIS-5] [REDIS-9] The staff dashboard (REDIS_DFA 4.3): an EJS page with the
// cache's numbers, Redis's INFO, job runs, and stock reports built from SQL aggregates.
const { randomUUID } = require("node:crypto");

const request = require("supertest");

const { runJob } = require("../../src/jobs/runner");
const { sequelize } = require("../../src/models");
const { confirmReservation } = require("../../src/modules/reservations");
const { signAccessToken } = require("../../src/shared/auth/access-token");
const { logger } = require("../../src/shared/logger");
const { getRedis, whenRedisReady } = require("../../src/shared/redis");
const { addLine, createProduct, createUser, expire, hold } = require("../factories");
const { ACCESS, anonymous, app } = require("../helpers/api");
const { resetDatabase } = require("../helpers/db");

const page = (user) => {
  const req = request(app).get("/staff/dashboard");
  return user ? req.set("Cookie", `${ACCESS}=${signAccessToken(user, randomUUID())}`) : req;
};

// The text of one <section>, tags removed, so assertions read like the page.
function sectionText(html, id) {
  const start = html.indexOf(`id="${id}"`);
  const end = html.indexOf("</section>", start);
  return html
    .slice(start, end)
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ");
}

const getDashboard = () => require("../../src/modules/dashboard/dashboard.service").getDashboard();

describe("Staff dashboard", () => {
  let staff;

  beforeEach(async () => {
    await resetDatabase();
    staff = await createUser({ role: "staff", name: "Sam Staff" });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe("access [EXP-9]", () => {
    it("renders the page for staff, with every section and no-store", async () => {
      const res = await page(staff);

      expect(res.status).to.equal(200);
      expect(res.headers["content-type"]).to.match(/^text\/html/);
      expect(res.headers["cache-control"]).to.equal("no-store");
      for (const id of ["cache", "redis", "sales", "low", "held", "discontinued", "jobs"]) {
        expect(res.text).to.include(`id="${id}"`);
      }
      expect(res.text).to.include("Signed in as Sam Staff (staff)");
      expect(res.text).to.include('<meta http-equiv="refresh" content="15">');
    });

    it("lets admins in too", async () => {
      expect((await page(await createUser({ role: "admin" }))).status).to.equal(200);
    });

    it("shows a customer a staff-only page with 403", async () => {
      const res = await page(await createUser());

      expect(res.status).to.equal(403);
      expect(res.headers["content-type"]).to.match(/^text\/html/);
      expect(res.text).to.include("Staff only");
    });

    it("shows a signed-out browser a sign-in page with 401, linking to fe's login", async () => {
      const res = await page(null);

      expect(res.status).to.equal(401);
      expect(res.text).to.include("Sign in to see the dashboard");
      expect(res.text).to.include('href="http://localhost:3000/login"');
    });

    it("leaves other errors to the JSON error handler", async () => {
      vi.spyOn(sequelize, "query").mockRejectedValueOnce(new Error("boom"));
      vi.spyOn(logger, "error").mockImplementation(() => {});

      const res = await page(staff);

      expect(res.status).to.equal(500);
      expect(res.body.error.code).to.equal("INTERNAL");
    });

    it("escapes what staff typed", async () => {
      await createProduct({ name: '<img src=x onerror="alert(1)">', onHand: 1 });

      const res = await page(staff);

      expect(res.text).to.not.include("<img src=x");
      expect(res.text).to.include("&lt;img src=x onerror=&#34;alert(1)&#34;&gt;");
    });
  });

  describe("cache and Redis [REDIS-5] [REDIS-9]", () => {
    it("shows the catalog's hits, misses and ratio, and Redis's memory and policy", async () => {
      await createProduct({ name: "Mug" });
      await anonymous().get("/products");
      await anonymous().get("/products");
      await anonymous().get("/products");
      await new Promise((resolve) => setTimeout(resolve, 50));

      const res = await page(staff);
      const cache = sectionText(res.text, "cache");
      const redis = sectionText(res.text, "redis");

      expect(cache).to.include("Redis up");
      expect(cache).to.include("catalog:list 2 1 66.7%");
      expect(cache).to.include("Entry lifetime (TTL) 60 s");
      expect(redis).to.include("Eviction policy allkeys-lru");
      expect(redis).to.match(/Memory used [\d.]+[KM] of 64\.00M/);
    });

    it("still renders with Redis down, and says so", async () => {
      getRedis().disconnect();
      try {
        const res = await page(staff);

        expect(res.status).to.equal(200);
        expect(sectionText(res.text, "cache")).to.include("Redis down");
        expect(sectionText(res.text, "redis")).to.include("reachable. The catalog is answered from Postgres");
      } finally {
        getRedis().connect().catch(() => {});
        await whenRedisReady(2000);
      }
    });
  });

  describe("stock and sales reports [PG-5]", () => {
    it("sums units held per product, counting only live holds", async () => {
      const lamp = await createProduct({ name: "Desk lamp", onHand: 10 });
      const mug = await createProduct({ name: "Mug", onHand: 10 });
      await hold(await createUser(), [{ product: lamp, quantity: 2 }, { product: mug }]);
      await hold(await createUser(), [{ product: lamp, quantity: 3 }]);
      const old = await hold(await createUser(), [{ product: mug, quantity: 4 }]);
      await expire(old.id);

      const { stock } = await getDashboard();

      expect(stock.held.map(({ name, units, holds }) => [name, units, holds])).to.deep.equal([
        ["Desk lamp", 5, 2],
        ["Mug", 1, 1],
      ]);
    });

    it("totals bought reservations at their locked prices, all time and per store day", async () => {
      const lamp = await createProduct({ name: "Desk lamp", price: 6000, onHand: 10 });
      const mug = await createProduct({ name: "Mug", price: 1500, onHand: 10 });
      for (const [items, buyer] of [
        [[{ product: lamp }, { product: mug, quantity: 2 }], await createUser()],
        [[{ product: mug }], await createUser()],
      ]) {
        const reservation = await hold(buyer, items);
        await sequelize.transaction((transaction) =>
          confirmReservation({ userId: buyer.id, reservationId: reservation.id }, { transaction }),
        );
      }
      await hold(await createUser(), [{ product: lamp }]);
      await mug.update({ price: 9999 });

      const { revenue } = await getDashboard();
      const res = await page(staff);

      expect(revenue).to.include({ orders: 2, cents: 10500, orders7d: 2, cents7d: 10500 });
      expect(revenue.days).to.have.length(1);
      expect(revenue.days[0]).to.include({ orders: 2, cents: 10500 });
      expect(sectionText(res.text, "sales")).to.include("Bought, last 7 days $105.00 in 2 orders");
    });

    it("lists discontinued products still in carts, with HAVING dropping those in none", async () => {
      const poster = await createProduct({ name: "Poster", status: "discontinued" });
      const pencil = await createProduct({ name: "Pencil", status: "discontinued" });
      await createProduct({ name: "Old print", status: "discontinued" });
      const active = await createProduct({ name: "Mug" });
      await addLine(await createUser(), poster, 2);
      await addLine(await createUser(), poster, 1);
      await addLine(await createUser(), pencil, 5);
      await addLine(await createUser(), active, 1);

      const { stock } = await getDashboard();

      expect(stock.discontinued.map(({ name, carts, units }) => [name, carts, units])).to.deep.equal([
        ["Poster", 2, 3],
        ["Pencil", 1, 5],
      ]);
    });

    it("lists active products with 3 or fewer left, fewest first, and marks sold out in words", async () => {
      await createProduct({ name: "Plenty", onHand: 10 });
      await createProduct({ name: "Two left", onHand: 5, reserved: 3 });
      await createProduct({ name: "Gone", onHand: 2, reserved: 2 });
      await createProduct({ name: "Retired", onHand: 0, status: "discontinued" });

      const { stock } = await getDashboard();
      const res = await page(staff);

      expect(stock.low.map(({ name, available }) => [name, available])).to.deep.equal([
        ["Gone", 0],
        ["Two left", 2],
      ]);
      expect(sectionText(res.text, "low")).to.include("Gone sold out");
    });
  });

  describe("job runs [CRON-5]", () => {
    it("summarizes runs per job and lists the latest", async () => {
      const ok = { name: "demo-job", run: async () => ({ items: 3, details: {} }) };
      const failing = {
        name: "demo-job",
        run: async () => {
          throw new Error("the demo failed");
        },
      };
      await runJob(ok, { trigger: "manual" });
      await runJob(ok, { trigger: "schedule" });
      await runJob(failing, { trigger: "manual" });

      const { jobs } = await getDashboard();
      const res = await page(staff);

      expect(jobs.summary).to.have.length(1);
      expect(jobs.summary[0]).to.include({ job: "demo-job", runs: 3, failed: 1, skipped: 0 });
      expect(jobs.recent).to.have.length(3);
      const text = sectionText(res.text, "jobs");
      expect(text).to.include("demo-job 3 1 failures 0");
      expect(text).to.include("failed");
      expect(text).to.include("the demo failed");
    });

    it("says when nothing has run", async () => {
      const res = await page(staff);

      expect(sectionText(res.text, "jobs")).to.include("No job has run in the last 7 days");
    });
  });
});
