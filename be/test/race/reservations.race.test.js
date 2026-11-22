// The PoC race suite (CART-11, guide section 6): the eight required tests, the negative
// control, and the "Buy" / sweep races. Calls the reservations module directly, with no
// HTTP or front end. Real concurrency: every call gets its own pooled connection.
const { QueryTypes } = require("sequelize");

const { CartItem, Reservation, sequelize } = require("../../src/models");
const cartService = require("../../src/modules/cart/cart.service");
const {
  confirmReservation,
  releaseExpired,
  reserveCart,
} = require("../../src/modules/reservations");
const { addLine, createProduct, createUser, createUsers, expire, hold, reload } = require("../factories");
const { resetDatabase, selectOne } = require("../helpers/db");

const reserve = (user, items) =>
  sequelize.transaction((transaction) => reserveCart({ userId: user.id, items }, { transaction }));

const line = (product, quantity = 1, expectedPriceCents = product.price) => ({
  productId: product.id,
  quantity,
  expectedPriceCents,
});

const settled = async (promises) => {
  const results = await Promise.allSettled(promises);
  return {
    fulfilled: results.filter((result) => result.status === "fulfilled").map((result) => result.value),
    rejected: results.filter((result) => result.status === "rejected").map((result) => result.reason),
  };
};

const countReservations = () => Reservation.count();

describe("PoC: the checkout reservation step [CART-6] [CART-11.1] [CART-11.2]", () => {
  beforeEach(resetDatabase);

  it("has a pool at least as large as the biggest race below (otherwise it proves nothing)", () => {
    expect(sequelize.config.pool.max).to.be.at.least(50);
  });

  it("1. two customers, one unit, at once: exactly one gets it, the other gets the specific 409", async () => {
    const product = await createProduct({ onHand: 1 });
    const [ana, ben] = await createUsers(2);

    const { fulfilled, rejected } = await settled([reserve(ana, [line(product)]), reserve(ben, [line(product)])]);

    expect(fulfilled).to.have.length(1);
    expect(rejected).to.have.length(1);
    expect(rejected[0].status).to.equal(409);
    expect(rejected[0].code).to.equal("CHECKOUT_BLOCKED");
    expect(rejected[0].extra.items).to.deep.equal([
      { productId: Number(product.id), reason: "HELD_BY_OTHERS", requested: 1, available: 0 },
    ]);
  });

  it("2. after that race: reserved = 1, one reservation row, on_hand unchanged", async () => {
    const product = await createProduct({ onHand: 1 });
    const [ana, ben] = await createUsers(2);

    await settled([reserve(ana, [line(product)]), reserve(ben, [line(product)])]);

    const after = await reload(product);
    expect(after.reserved).to.equal(1);
    expect(after.onHand).to.equal(1);
    expect(await countReservations()).to.equal(1);
  });

  it("3. 50 customers, 10 units: exactly 10 holds, and reserved never passes on_hand", async () => {
    const product = await createProduct({ onHand: 10 });
    const customers = await createUsers(50);

    const { fulfilled, rejected } = await settled(customers.map((customer) => reserve(customer, [line(product)])));

    expect(fulfilled).to.have.length(10);
    expect(rejected).to.have.length(40);
    expect(rejected.every((error) => error.code === "CHECKOUT_BLOCKED")).to.equal(true);
    const after = await reload(product);
    expect(after.reserved).to.equal(10);
    expect(await countReservations()).to.equal(10);
  });

  it("4. a multi-item checkout where one line fails holds nothing for any line", async () => {
    const plenty = await createProduct({ onHand: 10 });
    const scarce = await createProduct({ onHand: 1 });
    const customer = await createUser();

    const { rejected } = await settled([reserve(customer, [line(plenty, 2), line(scarce, 3)])]);

    expect(rejected[0].extra.items).to.deep.equal([
      { productId: Number(scarce.id), reason: "INSUFFICIENT_STOCK", requested: 3, available: 1 },
    ]);
    expect((await reload(plenty)).reserved).to.equal(0);
    expect((await reload(scarce)).reserved).to.equal(0);
    expect(await countReservations()).to.equal(0);
  });

  it("5. carts locking the same products in opposite orders finish without a deadlock", async () => {
    const first = await createProduct({ onHand: 100 });
    const second = await createProduct({ onHand: 100 });
    const customers = await createUsers(40);

    const { fulfilled, rejected } = await settled(
      customers.map((customer, index) =>
        reserve(customer, index % 2 === 0 ? [line(first), line(second)] : [line(second), line(first)]),
      ),
    );

    expect(rejected.map((error) => error.message)).to.deep.equal([]);
    expect(fulfilled).to.have.length(40);
    expect((await reload(first)).reserved).to.equal(40);
    expect((await reload(second)).reserved).to.equal(40);
  });

  it("6. a price changed before the reserve: PRICE_CHANGED with both prices, nothing held", async () => {
    const product = await createProduct({ price: 6500 });
    const customer = await createUser();

    const { rejected } = await settled([reserve(customer, [line(product, 1, 6000)])]);

    expect(rejected[0].code).to.equal("CHECKOUT_BLOCKED");
    expect(rejected[0].extra.items).to.deep.equal([
      { productId: Number(product.id), reason: "PRICE_CHANGED", expectedPriceCents: 6000, currentPriceCents: 6500 },
    ]);
    expect((await reload(product)).reserved).to.equal(0);
  });

  it("7. an expired hold can't be bought, and the sweep returns its stock", async () => {
    const product = await createProduct({ onHand: 1 });
    const customer = await createUser();
    const reservation = await hold(customer, [{ product }]);
    await expire(reservation.id);

    const { rejected } = await settled([
      sequelize.transaction((transaction) =>
        confirmReservation({ userId: customer.id, reservationId: reservation.id }, { transaction }),
      ),
    ]);
    expect(rejected[0].code).to.equal("RESERVATION_CLOSED");
    expect(rejected[0].extra.status).to.equal("expired");

    expect(await releaseExpired()).to.equal(1);
    expect((await reload(product)).reserved).to.equal(0);
    expect((await Reservation.findByPk(reservation.id)).status).to.equal("expired");
  });

  it("8. a double-clicked checkout makes one hold", async () => {
    const product = await createProduct({ onHand: 5 });
    const customer = await createUser();
    await addLine(customer, product, 1);
    const items = [line(product)];

    const { fulfilled, rejected } = await settled([
      cartService.checkout(customer.id, items),
      cartService.checkout(customer.id, items),
    ]);

    expect(fulfilled).to.have.length(1);
    expect(rejected[0].code).to.equal("CHECKOUT_IN_PROGRESS");
    expect(rejected[0].extra.reservationId).to.equal(fulfilled[0].id);
    expect(await countReservations()).to.equal(1);
    expect((await reload(product)).reserved).to.equal(1);
  });

  it("8b. the partial unique index stops a second hold even without the cart lock", async () => {
    const product = await createProduct({ onHand: 5 });
    const customer = await createUser();

    const { fulfilled, rejected } = await settled([reserve(customer, [line(product)]), reserve(customer, [line(product)])]);

    expect(fulfilled).to.have.length(1);
    expect(rejected[0].code).to.equal("CHECKOUT_IN_PROGRESS");
    expect((await reload(product)).reserved).to.equal(1);
  });
});

describe("PoC negative control: the same step without FOR UPDATE oversells", () => {
  beforeEach(resetDatabase);

  // Read without a lock, wait a moment, then write back what was read. Used only here.
  function naiveReserve(user, product) {
    return sequelize.transaction(async (transaction) => {
      const row = await selectOne("SELECT on_hand, reserved FROM products WHERE id = :id", { id: product.id });
      await sequelize.query("SELECT pg_sleep(0.1)", { transaction });
      if (row.on_hand - row.reserved < 1) throw new Error("sold out");
      await sequelize.query("UPDATE products SET reserved = :reserved WHERE id = :id", {
        replacements: { reserved: row.reserved + 1, id: product.id },
        transaction,
      });
      await sequelize.query(
        "INSERT INTO reservations (user_id, expires_at) VALUES (:userId, now() + interval '15 minutes')",
        { replacements: { userId: user.id }, type: QueryTypes.INSERT, transaction },
      );
    });
  }

  it("both customers get the last unit, which the race tests above would catch", async () => {
    const product = await createProduct({ onHand: 1 });
    const [ana, ben] = await createUsers(2);

    const { fulfilled } = await settled([naiveReserve(ana, product), naiveReserve(ben, product)]);

    expect(fulfilled).to.have.length(2);
    expect(await countReservations()).to.equal(2);
    // The counter says 1, but two holds exist for one unit: oversold.
    expect((await reload(product)).reserved).to.equal(1);
  });
});

describe("Holds ending at the same moment [CART-4] [CRON-6]", () => {
  beforeEach(resetDatabase);

  const buy = (user, reservation) =>
    sequelize.transaction((transaction) =>
      confirmReservation({ userId: user.id, reservationId: reservation.id }, { transaction }),
    );

  it('"Buy" and the sweep on an expired hold: the sweep wins, "Buy" is refused', async () => {
    const product = await createProduct({ onHand: 2 });
    const customer = await createUser();
    const reservation = await hold(customer, [{ product }]);
    await expire(reservation.id);

    const [bought, swept] = await Promise.allSettled([buy(customer, reservation), releaseExpired()]);

    expect(bought.status).to.equal("rejected");
    expect(bought.reason.code).to.equal("RESERVATION_CLOSED");
    // The sweep released it now, or "Buy" held its lock and the next sweep does.
    const released = swept.value + (await releaseExpired());
    expect(released).to.equal(1);
    const after = await reload(product);
    expect(after).to.include({ onHand: 2, reserved: 0 });
  });

  it('"Buy" and the sweep on a live hold: "Buy" wins, the sweep releases nothing', async () => {
    const product = await createProduct({ onHand: 2 });
    const customer = await createUser();
    const reservation = await hold(customer, [{ product }]);

    const [bought, swept] = await Promise.allSettled([buy(customer, reservation), releaseExpired()]);

    expect(bought.status).to.equal("fulfilled");
    expect(swept.value).to.equal(0);
    expect(await reload(product)).to.include({ onHand: 1, reserved: 0 });
  });

  it("two sweeps at once release each expired hold exactly once (SKIP LOCKED)", async () => {
    const product = await createProduct({ onHand: 10 });
    const customers = await createUsers(6);
    for (const customer of customers) {
      const reservation = await hold(customer, [{ product }]);
      await expire(reservation.id);
    }
    expect((await reload(product)).reserved).to.equal(6);

    const [first, second] = await Promise.all([releaseExpired(), releaseExpired()]);

    expect(first + second).to.equal(6);
    expect((await reload(product)).reserved).to.equal(0);
    expect(await Reservation.count({ where: { status: "expired" } })).to.equal(6);
  });

  it("the sweep leaves live holds and bought lines alone", async () => {
    const product = await createProduct({ onHand: 3 });
    const [live, ended] = await createUsers(2);
    await hold(live, [{ product }]);
    const old = await hold(ended, [{ product }]);
    await expire(old.id);
    await addLine(live, product, 1);

    expect(await releaseExpired()).to.equal(1);
    expect((await reload(product)).reserved).to.equal(1);
    expect(await CartItem.count()).to.equal(1);
  });
});
