// [CART-4] [CART-5] [CART-7] [CART-9.1] to [CART-9.5] Checkout, "Buy" and cancel through
// HTTP, the five situations end to end, and account deletion.

const { env } = require("../../src/config/env");
const { CartItem, EmailOutbox, Product, Reservation, sequelize } = require("../../src/models");
const { notifyDiscontinued } = require("../../src/modules/cart");
const { releaseExpired } = require("../../src/modules/reservations");
const { addLine, checkoutBody, createProduct, createUser, expire, hold, reload } = require("../factories");
const { as } = require("../helpers/api");
const { resetDatabase, selectAll } = require("../helpers/db");

const lineOf = (res, product) => res.body.cart.items.find((item) => item.productId === Number(product.id));

describe("Checkout", () => {
  let customer;
  let api;

  beforeEach(async () => {
    await resetDatabase();
    customer = await createUser();
    api = as(customer);
  });

  describe("POST /cart/checkout", () => {
    it("holds the whole cart for 15 minutes at the prices on screen", async () => {
      const lamp = await createProduct({ price: 6000, onHand: 2 });
      const mug = await createProduct({ price: 1500, onHand: 5 });
      await addLine(customer, lamp, 1);
      await addLine(customer, mug, 2);

      const res = await api.post("/cart/checkout").send(checkoutBody([{ product: lamp }, { product: mug, quantity: 2 }]));

      expect(res.status).to.equal(201);
      const { reservation } = res.body;
      expect(reservation).to.include({ status: "pending", totalCents: 9000, confirmedAt: null });
      expect(reservation.items.map((item) => [item.productId, item.quantity, item.unitPriceCents])).to.deep.equal([
        [Number(lamp.id), 1, 6000],
        [Number(mug.id), 2, 1500],
      ]);
      const heldFor = new Date(reservation.expiresAt) - new Date(reservation.serverNow);
      expect(heldFor).to.be.within(14 * 60 * 1000, 15 * 60 * 1000 + 1000);
      expect((await reload(lamp)).reserved).to.equal(1);
      expect((await reload(mug)).reserved).to.equal(2);
    });

    it("records the checked-out prices as seen", async () => {
      const product = await createProduct({ price: 6000 });
      await addLine(customer, product, 1, { lastSeenPrice: 5000 });

      await api.post("/cart/checkout").send(checkoutBody([{ product }]));

      expect((await CartItem.findOne({ where: { productId: product.id } })).lastSeenPrice).to.equal(6000);
    });

    it("a price saved a second before the click: 409 PRICE_CHANGED with both prices, nothing held [CART-7]", async () => {
      const product = await createProduct({ price: 6000 });
      await addLine(customer, product, 1);
      // Staff change the price after the cart rendered at $60.
      await product.update({ price: 6500 });

      const res = await api.post("/cart/checkout").send(checkoutBody([{ product, expectedPriceCents: 6000 }]));

      expect(res.status).to.equal(409);
      expect(res.body.error.code).to.equal("CHECKOUT_BLOCKED");
      expect(res.body.error.items).to.deep.equal([
        { productId: Number(product.id), reason: "PRICE_CHANGED", expectedPriceCents: 6000, currentPriceCents: 6500 },
      ]);
      expect(await Reservation.count()).to.equal(0);
      expect((await reload(product)).reserved).to.equal(0);
    });

    it("a staff price update racing a checkout: the hold gets the price sent, or PRICE_CHANGED, never another", async () => {
      for (let round = 0; round < 5; round += 1) {
        await resetDatabase();
        const shopper = await createUser();
        const product = await createProduct({ price: 6000 });
        await addLine(shopper, product, 1);

        const [checkoutResult] = await Promise.all([
          as(shopper).post("/cart/checkout").send(checkoutBody([{ product, expectedPriceCents: 6000 }])),
          sequelize.transaction(async (transaction) => {
            await sequelize.query("SELECT pg_sleep(0.02)", { transaction });
            await Product.update({ price: 6500 }, { where: { id: product.id }, transaction });
          }),
        ]);

        if (checkoutResult.status === 201) {
          expect(checkoutResult.body.reservation.items[0].unitPriceCents).to.equal(6000);
        } else {
          expect(checkoutResult.body.error.items[0]).to.include({ reason: "PRICE_CHANGED", currentPriceCents: 6500 });
        }
      }
    });

    it("lists every blocked line, stock reasons before price changes", async () => {
      const scarce = await createProduct({ onHand: 1 });
      const gone = await createProduct({ status: "discontinued" });
      const pricier = await createProduct({ price: 7000 });
      await addLine(customer, scarce, 3);
      await addLine(customer, gone, 1);
      await addLine(customer, pricier, 1);

      const res = await api
        .post("/cart/checkout")
        .send(checkoutBody([{ product: pricier, expectedPriceCents: 6000 }, { product: scarce, quantity: 3 }, { product: gone }]));

      expect(res.body.error.items.map((item) => item.reason)).to.deep.equal([
        "INSUFFICIENT_STOCK",
        "DISCONTINUED",
        "PRICE_CHANGED",
      ]);
    });

    it("409 CART_CHANGED when a line is missing, extra, or has another quantity", async () => {
      const first = await createProduct();
      const second = await createProduct();
      await addLine(customer, first, 1);
      await addLine(customer, second, 2);

      const bodies = [
        checkoutBody([{ product: first }]),
        checkoutBody([{ product: first }, { product: second, quantity: 2 }, { product: await createProduct() }]),
        checkoutBody([{ product: first }, { product: second, quantity: 1 }]),
      ];
      for (const body of bodies) {
        const res = await api.post("/cart/checkout").send(body);
        expect(res.status).to.equal(409);
        expect(res.body.error.code).to.equal("CART_CHANGED");
      }
      expect(await Reservation.count()).to.equal(0);
    });

    it("409 CHECKOUT_IN_PROGRESS with the live hold's id", async () => {
      const product = await createProduct({ onHand: 5 });
      await addLine(customer, product, 1);
      const first = await api.post("/cart/checkout").send(checkoutBody([{ product }]));

      const second = await api.post("/cart/checkout").send(checkoutBody([{ product }]));

      expect(second.status).to.equal(409);
      expect(second.body.error).to.include({ code: "CHECKOUT_IN_PROGRESS", reservationId: first.body.reservation.id });
    });

    it("releases the customer's own expired hold first, then holds again", async () => {
      const product = await createProduct({ onHand: 1 });
      await addLine(customer, product, 1);
      const old = await hold(customer, [{ product }]);
      await expire(old.id);

      const res = await api.post("/cart/checkout").send(checkoutBody([{ product }]));

      expect(res.status).to.equal(201);
      expect((await Reservation.findByPk(old.id)).status).to.equal("expired");
      expect((await reload(product)).reserved).to.equal(1);
    });

    it("needs a verified email when REQUIRE_VERIFIED_EMAIL is on", async () => {
      const unverified = await createUser({ emailVerifiedAt: null });
      env.auth.requireVerifiedEmail = true;
      try {
        const res = await as(unverified).post("/cart/checkout").send({ items: [] });
        expect(res.status).to.equal(403);
        expect(res.body.error.code).to.equal("EMAIL_NOT_VERIFIED");
      } finally {
        env.auth.requireVerifiedEmail = false;
      }
    });

    it("is rate limited per user: the 21st checkout in 15 minutes gets 429", async () => {
      const statuses = [];
      for (let i = 0; i < 21; i += 1) statuses.push((await api.post("/cart/checkout").send({})).status);
      expect(statuses.slice(0, 20).every((status) => status === 400)).to.equal(true);
      expect(statuses[20]).to.equal(429);
    });

    it("validates the items: 1 to 50 objects, no product twice, JSON numbers", async () => {
      const cases = [
        {},
        { items: [] },
        { items: "all" },
        { items: [1] },
        { items: [{ productId: 1, quantity: 1, expectedPriceCents: 100 }, { productId: 1, quantity: 2, expectedPriceCents: 100 }] },
        { items: [{ productId: 1, quantity: 1 }] },
        { items: [{ productId: 1, quantity: 1, expectedPriceCents: "100" }] },
        { items: [{ productId: 1, quantity: 1, expectedPriceCents: -1 }] },
      ];
      for (const body of cases) {
        const res = await api.post("/cart/checkout").send(body);
        expect(res.status, JSON.stringify(body)).to.equal(400);
        expect(res.body.error.code).to.equal("VALIDATION_FAILED");
      }
    });
  });

  describe("/reservations/:id", () => {
    async function startCheckout(product) {
      await addLine(customer, product, 1);
      const res = await api.post("/cart/checkout").send(checkoutBody([{ product }]));
      return res.body.reservation;
    }

    it('"Buy" confirms the hold, takes the stock and deletes the bought lines', async () => {
      const product = await createProduct({ onHand: 3 });
      const reservation = await startCheckout(product);

      const res = await api.post(`/reservations/${reservation.id}/confirm`);

      expect(res.status).to.equal(200);
      expect(res.body.reservation.status).to.equal("confirmed");
      expect(res.body.reservation.confirmedAt).to.be.a("string");
      expect(await reload(product)).to.include({ onHand: 2, reserved: 0 });
      expect(await CartItem.count()).to.equal(0);
      expect((await api.get(`/reservations/${reservation.id}`)).body.reservation.status).to.equal("confirmed");
    });

    it('"Buy" twice returns the same order and takes the stock once', async () => {
      const product = await createProduct({ onHand: 3 });
      const reservation = await startCheckout(product);

      const first = await api.post(`/reservations/${reservation.id}/confirm`);
      const second = await api.post(`/reservations/${reservation.id}/confirm`);

      expect(second.status).to.equal(200);
      expect(second.body.reservation.confirmedAt).to.equal(first.body.reservation.confirmedAt);
      expect((await reload(product)).onHand).to.equal(2);
    });

    it('"Buy" after expires_at: 409 RESERVATION_CLOSED, even before the sweep', async () => {
      const product = await createProduct({ onHand: 3 });
      const reservation = await startCheckout(product);
      await expire(reservation.id);

      const res = await api.post(`/reservations/${reservation.id}/confirm`);

      expect(res.status).to.equal(409);
      expect(res.body.error).to.include({ code: "RESERVATION_CLOSED", status: "expired" });
      expect((await api.get(`/reservations/${reservation.id}`)).body.reservation.status).to.equal("expired");
      expect(await CartItem.count()).to.equal(1);
    });

    it("cancel returns the stock and leaves the lines; cancelling again is still 204", async () => {
      const product = await createProduct({ onHand: 3 });
      const reservation = await startCheckout(product);

      expect((await api.post(`/reservations/${reservation.id}/release`)).status).to.equal(204);
      expect((await api.post(`/reservations/${reservation.id}/release`)).status).to.equal(204);

      expect(await reload(product)).to.include({ onHand: 3, reserved: 0 });
      expect((await Reservation.findByPk(reservation.id)).status).to.equal("released");
      expect(await CartItem.count()).to.equal(1);
      expect((await api.get("/cart")).body.cart.canCheckout).to.equal(true);
    });

    it("can't cancel an order: 409 RESERVATION_CONFIRMED", async () => {
      const product = await createProduct({ onHand: 3 });
      const reservation = await startCheckout(product);
      await api.post(`/reservations/${reservation.id}/confirm`);

      const res = await api.post(`/reservations/${reservation.id}/release`);

      expect(res.status).to.equal(409);
      expect(res.body.error.code).to.equal("RESERVATION_CONFIRMED");
    });

    it("answers 404 for someone else's reservation and for a malformed id", async () => {
      const product = await createProduct({ onHand: 3 });
      const reservation = await startCheckout(product);
      const stranger = as(await createUser());

      for (const res of [
        await stranger.get(`/reservations/${reservation.id}`),
        await stranger.post(`/reservations/${reservation.id}/confirm`),
        await stranger.post(`/reservations/${reservation.id}/release`),
        await api.get("/reservations/not-a-uuid"),
        await api.get("/reservations/00000000-0000-4000-8000-000000000000"),
      ]) {
        expect(res.status).to.equal(404);
      }
      expect((await Reservation.findByPk(reservation.id)).status).to.equal("pending");
    });
  });

  describe("the five situations [CART-9]", () => {
    it("1. 3 in the cart yesterday, 1 left today: the line stays at 3, blocked, nothing changed for them", async () => {
      const product = await createProduct({ onHand: 5 });
      await addLine(customer, product, 3);
      await product.update({ onHand: 1 });

      const cart = await api.get("/cart");
      expect(lineOf(cart, product)).to.include({ quantity: 3, available: 1, state: "INSUFFICIENT_STOCK" });
      expect(cart.body.cart.canCheckout).to.equal(false);

      const res = await api.post("/cart/checkout").send(checkoutBody([{ product, quantity: 3 }]));
      expect(res.body.error.items).to.deep.equal([
        { productId: Number(product.id), reason: "INSUFFICIENT_STOCK", requested: 3, available: 1 },
      ]);
      expect((await CartItem.findOne({ where: { productId: product.id } })).quantity).to.equal(3);
    });

    it("2. two customers, last unit: B's line is held by others, then available again after A's hold expires", async () => {
      const product = await createProduct({ onHand: 1 });
      const other = await createUser();
      await addLine(customer, product, 1);
      await addLine(other, product, 1);

      const [first, second] = await Promise.all([
        api.post("/cart/checkout").send(checkoutBody([{ product }])),
        as(other).post("/cart/checkout").send(checkoutBody([{ product }])),
      ]);
      const [winner, loser] = first.status === 201 ? [first, as(other)] : [second, api];
      expect([first.status, second.status].sort()).to.deep.equal([201, 409]);
      const blocked = first.status === 409 ? first : second;
      expect(blocked.body.error.items).to.deep.equal([
        { productId: Number(product.id), reason: "HELD_BY_OTHERS", requested: 1, available: 0 },
      ]);
      expect(lineOf(await loser.get("/cart"), product).state).to.equal("HELD_BY_OTHERS");

      await expire(winner.body.reservation.id);
      await releaseExpired();
      expect(lineOf(await loser.get("/cart"), product).state).to.equal("AVAILABLE");
    });

    it("3. $50 → $60 in the cart: sees $60 with $50 noted, buys at $60, a later change doesn't touch the hold", async () => {
      const product = await createProduct({ price: 5000, onHand: 3 });
      await addLine(customer, product, 1);
      await product.update({ price: 6000 });

      const line = lineOf(await api.get("/cart"), product);
      expect(line).to.include({ priceCents: 6000, previousPriceCents: 5000, state: "AVAILABLE" });

      const checkout = await api.post("/cart/checkout").send(checkoutBody([{ product, expectedPriceCents: 6000 }]));
      await product.update({ price: 7000 });
      const bought = await api.post(`/reservations/${checkout.body.reservation.id}/confirm`);

      expect(bought.body.reservation).to.include({ status: "confirmed", totalCents: 6000 });
      expect(bought.body.reservation.items[0].unitPriceCents).to.equal(6000);
    });

    it("4. discontinued while in 8 carts: 8 emails queued in that transaction, lines blocked, a pending hold still bought", async () => {
      const product = await createProduct({ onHand: 20, name: "Desk lamp" });
      // 8 carts: 7 owners, plus one who had already checked out before the discontinue.
      const owners = await Promise.all(Array.from({ length: 7 }, () => createUser()));
      for (const owner of owners) await addLine(owner, product, 1);
      const holder = await createUser();
      await addLine(holder, product, 1);
      const pending = await as(holder).post("/cart/checkout").send(checkoutBody([{ product }]));

      await sequelize.transaction(async (transaction) => {
        await Product.update({ status: "discontinued" }, { where: { id: product.id }, transaction });
        await notifyDiscontinued(product.id, { transaction });
      });

      const emails = await EmailOutbox.findAll({ where: { template: "cart-changed" } });
      expect(emails).to.have.length(8);
      expect(emails[0].data.items[0]).to.deep.equal({
        name: "Desk lamp",
        message: "No longer sold. It's still in your cart: remove it to check out.",
      });
      expect(lineOf(await as(owners[0]).get("/cart"), product).state).to.equal("DISCONTINUED");
      expect((await as(owners[0]).post("/cart/items").send({ productId: Number(product.id), quantity: 1 })).body.error.code).to.equal(
        "PRODUCT_UNAVAILABLE",
      );
      // Nobody's line was removed for them.
      expect(await CartItem.count({ where: { productId: product.id } })).to.equal(8);

      const bought = await as(holder).post(`/reservations/${pending.body.reservation.id}/confirm`);
      expect(bought.status).to.equal(200);
    });

    it("4b. no email is queued if the discontinue transaction rolls back", async () => {
      const product = await createProduct();
      await addLine(customer, product, 1);

      await sequelize
        .transaction(async (transaction) => {
          await notifyDiscontinued(product.id, { transaction });
          throw new Error("staff update failed");
        })
        .catch(() => {});

      expect(await EmailOutbox.count()).to.equal(0);
    });

    it("5. a cart left for 6 weeks: same lines, recomputed, nothing released", async () => {
      const product = await createProduct({ price: 5000, onHand: 4 });
      const gone = await createProduct({ status: "active", onHand: 2 });
      await addLine(customer, product, 2);
      await addLine(customer, gone, 1);
      await sequelize.query("UPDATE cart_items SET created_at = now() - interval '42 days', updated_at = now() - interval '42 days'");
      await product.update({ price: 5500 });
      await product.update({ price: 6000 });
      await gone.update({ status: "discontinued" });

      const cart = await api.get("/cart");

      expect(cart.body.cart.items).to.have.length(2);
      expect(lineOf(cart, product)).to.include({ quantity: 2, priceCents: 6000, previousPriceCents: 5000, state: "AVAILABLE" });
      expect(lineOf(cart, gone).state).to.equal("DISCONTINUED");
      expect(await Reservation.count()).to.equal(0);
    });
  });

  describe("account deletion [AUTH]", () => {
    it("releases a pending hold, returns its stock, and deletes the cart", async () => {
      const password = "correct horse battery";
      const owner = await createUser({ password });
      const product = await createProduct({ onHand: 2 });
      await addLine(owner, product, 1);
      const checkout = await as(owner).post("/cart/checkout").send(checkoutBody([{ product }]));
      expect(checkout.status).to.equal(201);

      const res = await as(owner).delete("/auth/account").send({ password });

      expect(res.status).to.equal(204);
      expect((await reload(product)).reserved).to.equal(0);
      expect((await Reservation.findByPk(checkout.body.reservation.id)).status).to.equal("released");
      expect(await selectAll("SELECT id FROM carts WHERE user_id = :id", { id: owner.id })).to.have.length(0);
    });
  });
});
