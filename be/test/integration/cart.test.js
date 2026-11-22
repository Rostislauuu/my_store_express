// [CART-1] [CART-2] [CART-3] [CART-8] Cart endpoints through HTTP, every code in CART_DFA 7.

const { cartConfig } = require("../../src/config/cart");
const { CartItem, sequelize } = require("../../src/models");
const cartService = require("../../src/modules/cart/cart.service");
const { addLine, createProduct, createUser, expire, hold } = require("../factories");
const { anonymous, as } = require("../helpers/api");
const { countQueries, resetDatabase } = require("../helpers/db");

const lineOf = (res, product) => res.body.cart.items.find((item) => item.productId === Number(product.id));

describe("Cart endpoints", () => {
  let customer;
  let api;

  beforeEach(async () => {
    await resetDatabase();
    customer = await createUser();
    api = as(customer);
  });

  describe("GET /cart", () => {
    it("needs a session", async () => {
      const res = await anonymous().get("/cart");
      expect(res.status).to.equal(401);
      expect(res.body.error.code).to.equal("UNAUTHENTICATED");
    });

    it("is an empty cart for a customer who never added anything, and creates nothing", async () => {
      const res = await api.get("/cart");
      expect(res.status).to.equal(200);
      expect(res.headers["cache-control"]).to.equal("no-store");
      expect(res.body.cart).to.include({ itemCount: 0, subtotalCents: 0, canCheckout: false, activeCheckout: null });
      expect(res.body.cart.items).to.deep.equal([]);
      expect(res.body.cart.serverNow).to.be.a("string");
    });

    it("shows current price, availability and state on every line", async () => {
      const product = await createProduct({ price: 6000, onHand: 1, name: "Desk lamp" });
      await addLine(customer, product, 3, { lastSeenPrice: 5000 });

      const res = await api.get("/cart");

      expect(res.body.cart.items).to.deep.equal([
        {
          productId: Number(product.id),
          name: "Desk lamp",
          imageUrl: null,
          quantity: 3,
          priceCents: 6000,
          previousPriceCents: 5000,
          lineTotalCents: 18000,
          available: 1,
          state: "INSUFFICIENT_STOCK",
        },
      ]);
      expect(res.body.cart).to.include({ itemCount: 3, subtotalCents: 18000, canCheckout: false });
    });

    it("runs two queries for 1 line and for 20 lines [SEQ-8] [SEQ-9]", async () => {
      await addLine(customer, await createProduct(), 1);
      const forOne = await countQueries(() => cartService.getCart(customer.id));
      for (let i = 0; i < 19; i += 1) await addLine(customer, await createProduct(), 1);
      const forTwenty = await countQueries(() => cartService.getCart(customer.id));

      expect(forOne).to.equal(2);
      expect(forTwenty).to.equal(2);
    });

    it("shows nothing of another customer's cart", async () => {
      const other = await createUser();
      await addLine(other, await createProduct(), 2);

      const res = await api.get("/cart");
      expect(res.body.cart.items).to.have.length(0);
    });
  });

  describe("POST /cart/items", () => {
    it("adds a line at the current price", async () => {
      const product = await createProduct({ price: 4200, onHand: 5 });

      const res = await api.post("/cart/items").send({ productId: Number(product.id), quantity: 2 });

      expect(res.status).to.equal(204);
      const line = await CartItem.findOne({ where: { productId: product.id } });
      expect(line).to.include({ quantity: 2, lastSeenPrice: 4200 });
    });

    it("adds to an existing line instead of making a second one", async () => {
      const product = await createProduct({ onHand: 5 });
      await api.post("/cart/items").send({ productId: Number(product.id), quantity: 2 });
      await api.post("/cart/items").send({ productId: Number(product.id), quantity: 1 });

      const res = await api.get("/cart");
      expect(res.body.cart.items).to.have.length(1);
      expect(lineOf(res, product).quantity).to.equal(3);
    });

    it("refuses more than the customer can buy: 409 INSUFFICIENT_STOCK with available and inCart", async () => {
      const product = await createProduct({ onHand: 3 });
      await addLine(customer, product, 2);

      const res = await api.post("/cart/items").send({ productId: Number(product.id), quantity: 2 });

      expect(res.status).to.equal(409);
      expect(res.body.error).to.include({ code: "INSUFFICIENT_STOCK", available: 3, inCart: 2 });
    });

    it("refuses a total above 99 with 400 on quantity", async () => {
      const product = await createProduct({ onHand: 500 });
      await addLine(customer, product, 98);

      const res = await api.post("/cart/items").send({ productId: Number(product.id), quantity: 2 });

      expect(res.status).to.equal(400);
      expect(res.body.error.fields).to.deep.equal([
        { field: "quantity", message: "You can have up to 99 of a product in your cart." },
      ]);
    });

    it("refuses a discontinued product: 409 PRODUCT_UNAVAILABLE", async () => {
      const product = await createProduct({ status: "discontinued" });
      const res = await api.post("/cart/items").send({ productId: Number(product.id), quantity: 1 });
      expect(res.status).to.equal(409);
      expect(res.body.error.code).to.equal("PRODUCT_UNAVAILABLE");
    });

    it("answers 404 for a product that doesn't exist", async () => {
      const res = await api.post("/cart/items").send({ productId: 999999, quantity: 1 });
      expect(res.status).to.equal(404);
    });

    it("refuses a 51st line: 409 CART_FULL", async () => {
      const original = cartConfig.maxLines;
      cartConfig.maxLines = 2;
      try {
        await addLine(customer, await createProduct(), 1);
        await addLine(customer, await createProduct(), 1);
        const third = await createProduct();

        const res = await api.post("/cart/items").send({ productId: Number(third.id), quantity: 1 });

        expect(res.status).to.equal(409);
        expect(res.body.error).to.include({ code: "CART_FULL", maxLines: 2 });
      } finally {
        cartConfig.maxLines = original;
      }
    });

    it("validates the body: numbers must be JSON numbers, quantity 1 to 99", async () => {
      const cases = [
        [{ productId: "1", quantity: 1 }, "productId"],
        [{ productId: 1, quantity: "2" }, "quantity"],
        [{ productId: 1, quantity: 0 }, "quantity"],
        [{ productId: 1, quantity: 100 }, "quantity"],
        [{ productId: 1, quantity: 1.5 }, "quantity"],
        [{ productId: [1], quantity: 1 }, "productId"],
        [{ quantity: 1 }, "productId"],
      ];
      for (const [body, field] of cases) {
        const res = await api.post("/cart/items").send(body);
        expect(res.status, JSON.stringify(body)).to.equal(400);
        expect(res.body.error.fields.map((error) => error.field)).to.include(field);
      }
    });
  });

  describe("PATCH /cart/items/:productId", () => {
    it("allows a decrease even when the product is out of stock", async () => {
      const product = await createProduct({ onHand: 0 });
      await addLine(customer, product, 3);

      const res = await api.patch(`/cart/items/${product.id}`).send({ quantity: 1 });

      expect(res.status).to.equal(204);
      expect((await CartItem.findOne({ where: { productId: product.id } })).quantity).to.equal(1);
    });

    it("checks an increase like an add", async () => {
      const product = await createProduct({ onHand: 2 });
      await addLine(customer, product, 1);

      const res = await api.patch(`/cart/items/${product.id}`).send({ quantity: 3 });

      expect(res.status).to.equal(409);
      expect(res.body.error).to.include({ code: "INSUFFICIENT_STOCK", available: 2, inCart: 1 });
    });

    it("refuses an increase of a discontinued product, but allows a decrease", async () => {
      const product = await createProduct({ status: "discontinued" });
      await addLine(customer, product, 2);

      expect((await api.patch(`/cart/items/${product.id}`).send({ quantity: 3 })).body.error.code).to.equal(
        "PRODUCT_UNAVAILABLE",
      );
      expect((await api.patch(`/cart/items/${product.id}`).send({ quantity: 1 })).status).to.equal(204);
    });

    it('"Got it" with the current price clears the price notice', async () => {
      const product = await createProduct({ price: 6000 });
      await addLine(customer, product, 1, { lastSeenPrice: 5000 });

      const res = await api.patch(`/cart/items/${product.id}`).send({ seenPriceCents: 6000 });

      expect(res.status).to.equal(204);
      expect(lineOf(await api.get("/cart"), product).previousPriceCents).to.equal(null);
    });

    it('"Got it" with a stale price: 409 PRICE_CHANGED with the current price, notice kept', async () => {
      const product = await createProduct({ price: 6500 });
      await addLine(customer, product, 1, { lastSeenPrice: 5000 });

      const res = await api.patch(`/cart/items/${product.id}`).send({ seenPriceCents: 6000 });

      expect(res.status).to.equal(409);
      expect(res.body.error).to.include({ code: "PRICE_CHANGED", currentPriceCents: 6500 });
      expect(lineOf(await api.get("/cart"), product).previousPriceCents).to.equal(5000);
    });

    it("answers 404 for a product that isn't in the cart, including one in someone else's", async () => {
      const other = await createUser();
      const product = await createProduct();
      await addLine(other, product, 1);

      const res = await api.patch(`/cart/items/${product.id}`).send({ quantity: 2 });

      expect(res.status).to.equal(404);
      expect((await CartItem.findOne({ where: { productId: product.id } })).quantity).to.equal(1);
    });

    it("needs at least one of quantity and seenPriceCents, and a well-formed id", async () => {
      const product = await createProduct();
      await addLine(customer, product, 1);

      const empty = await api.patch(`/cart/items/${product.id}`).send({});
      expect(empty.status).to.equal(400);
      expect((await api.patch("/cart/items/abc").send({ quantity: 1 })).status).to.equal(404);
    });
  });

  describe("DELETE /cart/items/:productId", () => {
    it("removes the line, and answers 204 again when it's already gone", async () => {
      const product = await createProduct();
      await addLine(customer, product, 1);

      expect((await api.delete(`/cart/items/${product.id}`)).status).to.equal(204);
      expect((await api.delete(`/cart/items/${product.id}`)).status).to.equal(204);
      expect(await CartItem.count()).to.equal(0);
    });

    it("can't remove another customer's line", async () => {
      const other = await createUser();
      const product = await createProduct();
      await addLine(other, product, 1);

      expect((await api.delete(`/cart/items/${product.id}`)).status).to.equal(204);
      expect(await CartItem.count()).to.equal(1);
    });
  });

  describe("while a checkout is in progress", () => {
    it("freezes the cart: every edit answers 409 CHECKOUT_IN_PROGRESS with the hold's id", async () => {
      const product = await createProduct({ onHand: 5 });
      const other = await createProduct({ onHand: 5 });
      await addLine(customer, product, 1);
      const reservation = await hold(customer, [{ product }]);

      const responses = [
        await api.post("/cart/items").send({ productId: Number(other.id), quantity: 1 }),
        await api.patch(`/cart/items/${product.id}`).send({ quantity: 2 }),
        await api.delete(`/cart/items/${product.id}`),
      ];

      for (const res of responses) {
        expect(res.status).to.equal(409);
        expect(res.body.error).to.include({ code: "CHECKOUT_IN_PROGRESS", reservationId: reservation.id });
      }
      const cart = (await api.get("/cart")).body.cart;
      expect(cart.activeCheckout).to.deep.equal({
        reservationId: reservation.id,
        expiresAt: reservation.expiresAt.toISOString(),
      });
      expect(cart.canCheckout).to.equal(false);
      // The customer's own hold doesn't read as "held by others".
      expect(cart.items[0]).to.include({ state: "AVAILABLE", available: 5 });
    });

    it("unfreezes once the hold expires, before the sweep runs", async () => {
      const product = await createProduct({ onHand: 5 });
      await addLine(customer, product, 1);
      const reservation = await hold(customer, [{ product }]);
      await expire(reservation.id);

      const res = await api.patch(`/cart/items/${product.id}`).send({ quantity: 2 });

      expect(res.status).to.equal(204);
      expect((await api.get("/cart")).body.cart.activeCheckout).to.equal(null);
    });
  });

  describe("constraints [SEQ-11]", () => {
    it("rejects a raw UPDATE that would hold more than is on hand", async () => {
      const product = await createProduct({ onHand: 1 });
      let error;
      try {
        await sequelize.query("UPDATE products SET reserved = 2 WHERE id = :id", { replacements: { id: product.id } });
      } catch (caught) {
        error = caught;
      }
      expect(error?.parent?.constraint).to.equal("products_reserved_check");
    });
  });
});
