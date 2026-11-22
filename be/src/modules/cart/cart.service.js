// The cart (CART_DFA section 4.4). A cart holds no stock: it's a list of intentions,
// and every line's state is derived when it's read. Only the customer's own requests
// and a purchase change cart lines (CART-8). Every write locks the cart row first.
const { cartConfig } = require("../../config/cart");
const { env } = require("../../config/env");
const { Cart, CartItem, Product, ProductImage, User, sequelize } = require("../../models");
const { notFound } = require("../../shared/app-error");
const { logger } = require("../../shared/logger");
const { evaluateLine } = require("../../shared/stock/evaluate-line");
const { enqueueEmail } = require("../email");
const reservations = require("../reservations");

const errors = require("./cart.errors");

const PRODUCT_ATTRIBUTES = ["id", "name", "price", "status", "onHand", "reserved"];

// The customer's own pending hold, product id → quantity. Counted as available to them.
function heldByMeMap(hold) {
  return new Map((hold?.items ?? []).map((item) => [String(item.productId), item.quantity]));
}

// A live hold freezes the cart. A pending hold past its time doesn't: it's as good as
// expired, and its stock still counts as the customer's own until the sweep returns it.
async function assertNotFrozen(userId, transaction) {
  const hold = await reservations.getPendingHold(userId, { transaction });
  if (hold?.isLive()) throw errors.checkoutInProgress(hold.id);
  return hold;
}

/**
 * Two queries whatever the number of lines (SEQ-8, SEQ-9): the lines with their products,
 * and the customer's pending hold. Creates nothing: no cart row means an empty cart.
 */
async function getCart(userId) {
  const [lines, hold] = await Promise.all([
    CartItem.findAll({
      include: [
        { model: Cart, as: "cart", where: { userId }, attributes: [] },
        {
          model: Product,
          as: "product",
          attributes: PRODUCT_ATTRIBUTES,
          // The cover picture, joined in the same query (ITEMS_DFA 4.4): still two queries per cart.
          include: [{ model: ProductImage, as: "cover", attributes: ["storageKey"] }],
        },
      ],
      order: [
        ["createdAt", "ASC"],
        ["productId", "ASC"],
      ],
    }),
    reservations.getPendingHold(userId),
  ]);

  const now = new Date();
  const heldByMe = heldByMeMap(hold);
  const items = lines.map((line) => ({
    line,
    product: line.product,
    ...evaluateLine(line, line.product, heldByMe.get(String(line.productId)) ?? 0),
  }));
  const activeCheckout = hold?.isLive(now) ? { reservationId: hold.id, expiresAt: hold.expiresAt } : null;
  return { items, activeCheckout, serverNow: now };
}

// Add and increase are refused above what the customer can actually buy right now.
// The product row isn't locked: this is advice, and checkout's locked read decides.
async function loadBuyableProduct(productId, transaction) {
  const product = await Product.findByPk(productId, { attributes: PRODUCT_ATTRIBUTES, transaction });
  if (!product) throw notFound("This product doesn't exist.");
  if (product.status === "discontinued") throw errors.productUnavailable();
  return product;
}

function assertCanHold(product, quantity, { inCart, hold }) {
  const heldByMe = heldByMeMap(hold).get(String(product.id)) ?? 0;
  const { available } = evaluateLine({ quantity }, product, heldByMe);
  if (quantity > available) throw errors.insufficientStock({ available, inCart });
  if (quantity > cartConfig.maxLineQuantity) throw errors.tooManyOfProduct();
}

/** Adds to the line if it exists. The customer just saw the price on the product page. */
async function addItem(userId, { productId, quantity }) {
  await sequelize.transaction(async (transaction) => {
    const cart = await Cart.lockForUser(userId, transaction);
    const hold = await assertNotFrozen(userId, transaction);
    const product = await loadBuyableProduct(productId, transaction);
    const line = await CartItem.findOne({ where: { cartId: cart.id, productId }, transaction });
    const inCart = line?.quantity ?? 0;
    assertCanHold(product, inCart + quantity, { inCart, hold });

    if (line) {
      await line.update({ quantity: inCart + quantity, lastSeenPrice: product.price }, { transaction });
      return;
    }
    if ((await CartItem.count({ where: { cartId: cart.id }, transaction })) >= cartConfig.maxLines) {
      throw errors.cartFull();
    }
    await CartItem.create(
      { cartId: cart.id, productId, quantity, lastSeenPrice: product.price },
      { transaction },
    );
  });
}

/**
 * Changes the quantity, acknowledges the price ("Got it"), or both.
 * An increase is checked like an add; a decrease is always allowed.
 */
async function updateItem(userId, productId, { quantity, seenPriceCents }) {
  await sequelize.transaction(async (transaction) => {
    const cart = await Cart.lockForUser(userId, transaction);
    const hold = await assertNotFrozen(userId, transaction);
    const line = await CartItem.findOne({ where: { cartId: cart.id, productId }, transaction });
    if (!line) throw notFound("This product isn't in your cart.");

    const changes = {};
    if (quantity !== undefined && quantity !== line.quantity) {
      if (quantity > line.quantity) {
        const product = await loadBuyableProduct(productId, transaction);
        assertCanHold(product, quantity, { inCart: line.quantity, hold });
      }
      changes.quantity = quantity;
    }
    if (seenPriceCents !== undefined) {
      const product = await Product.findByPk(productId, { attributes: ["id", "price"], transaction });
      // Only the price that's still current can be acknowledged.
      if (product.price !== seenPriceCents) throw errors.priceChanged(product.price);
      changes.lastSeenPrice = seenPriceCents;
    }
    if (Object.keys(changes).length > 0) await line.update(changes, { transaction });
  });
}

/** Removing a line that isn't there is still a success. */
async function removeItem(userId, productId) {
  await sequelize.transaction(async (transaction) => {
    const cart = await Cart.lockForUser(userId, transaction);
    await assertNotFrozen(userId, transaction);
    await CartItem.destroy({ where: { cartId: cart.id, productId }, transaction });
  });
}

// The submitted lines must be exactly the cart's lines, as the customer saw them.
function sameLines(lines, submitted) {
  if (lines.length !== submitted.length) return false;
  const quantities = new Map(lines.map((line) => [String(line.productId), line.quantity]));
  return submitted.every((item) => quantities.get(String(item.productId)) === item.quantity);
}

/**
 * Turns the whole cart into a 15-minute hold, or refuses with a reason for every line
 * that can't be held (CART-4, CART-5). items: [{ productId, quantity, expectedPriceCents }],
 * exactly what was on screen. A price changed even a second before the click is caught
 * on the locked product row (CART-7).
 */
async function checkout(userId, items) {
  // The customer's own expired hold mustn't block them, so release it first (own transaction).
  await reservations.releaseExpired({ userId });

  try {
    const reservation = await sequelize.transaction(async (transaction) => {
      const cart = await Cart.lockForUser(userId, transaction);
      // A second click waits on the cart lock above, then finds the first click's hold here.
      const pending = await reservations.getPendingHold(userId, { transaction });
      if (pending) throw errors.checkoutInProgress(pending.id);

      const lines = await CartItem.findAll({ where: { cartId: cart.id }, transaction });
      if (!sameLines(lines, items)) throw errors.cartChanged();

      const held = await reservations.reserveCart({ userId, items }, { transaction });
      // The checked-out prices count as seen.
      for (const item of items) {
        await CartItem.update(
          { lastSeenPrice: item.expectedPriceCents },
          { where: { cartId: cart.id, productId: item.productId }, transaction },
        );
      }
      return held;
    });
    logger.info(`checkout held reservation=${reservation.id} user=${userId} lines=${items.length}`);
    return reservation;
  } catch (error) {
    if (error.code === "CHECKOUT_BLOCKED") {
      const reasons = error.extra.items.map((item) => `${item.productId}:${item.reason}`).join(",");
      logger.info(`checkout blocked user=${userId} reasons=${reasons}`);
    }
    throw error;
  }
}

/** "Buy". Confirms the hold and deletes the bought lines, in one transaction. */
async function confirm(userId, reservationId) {
  const reservation = await sequelize.transaction(async (transaction) => {
    const cart = await Cart.lockForUser(userId, transaction);
    const { reservation: confirmed, confirmedNow } = await reservations.confirmReservation(
      { userId, reservationId },
      { transaction },
    );
    if (confirmedNow) {
      await CartItem.destroy({
        where: { cartId: cart.id, productId: confirmed.items.map((item) => item.productId) },
        transaction,
      });
      logger.info(`order confirmed reservation=${reservationId} user=${userId}`);
    }
    return confirmed;
  });
  return reservation;
}

/** "Cancel checkout": the stock goes back on sale and the cart is editable again. */
async function cancel(userId, reservationId) {
  await sequelize.transaction(async (transaction) => {
    await Cart.lockForUser(userId, transaction);
    await reservations.releaseReservation({ userId, reservationId }, { transaction });
  });
}

function getReservation(userId, reservationId) {
  return reservations.getReservation(userId, reservationId);
}

/**
 * Situation 4. Queues one cart-changed email to each owner of a cart that contains the
 * product, in the transaction that discontinues it. Nobody's line is removed for them.
 * The catalog (M2) calls this when a product's status changes from active.
 */
async function notifyDiscontinued(productId, { transaction }) {
  const lines = await CartItem.findAll({
    where: { productId },
    include: [
      { model: Cart, as: "cart", include: [{ model: User, as: "user" }] },
      { model: Product, as: "product", attributes: ["id", "name"] },
    ],
    transaction,
  });
  let queued = 0;
  for (const line of lines) {
    const user = line.cart.user;
    if (!user) continue;
    await enqueueEmail(
      {
        to: user.email,
        template: "cart-changed",
        data: {
          name: user.name,
          items: [{ name: line.product.name, message: "No longer sold. It's still in your cart: remove it to check out." }],
          cartUrl: `${env.feUrl}/cart`,
        },
        userId: user.id,
      },
      { transaction },
    );
    queued += 1;
  }
  return queued;
}

/** Account deletion: releases a pending hold, then deletes the cart (lines cascade). */
async function deleteForUser(userId, { transaction }) {
  // Cart first, then the hold, the same lock order as checkout.
  await Cart.findOne({ where: { userId }, lock: transaction.LOCK.UPDATE, transaction });
  await reservations.releaseForUser(userId, { transaction });
  await Cart.destroy({ where: { userId }, transaction });
}

module.exports = {
  getCart,
  addItem,
  updateItem,
  removeItem,
  checkout,
  confirm,
  cancel,
  getReservation,
  notifyDiscontinued,
  deleteForUser,
};
