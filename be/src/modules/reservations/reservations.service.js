// The checkout reservation step: the moment a cart stops being a wishlist and starts
// holding stock (CART-11). No Express and nothing about carts: callers pass plain items
// and own the transaction, so the race suite runs this directly.
//
// Lock order on every path: reservation, then products in id order. The cart module
// takes its cart lock before calling in, which gives cart → reservation → products.
// Stock columns change only here, always under those locks, and
// CHECK (reserved >= 0 AND reserved <= on_hand) backs that up.
const { QueryTypes, UniqueConstraintError } = require("sequelize");

const { cartConfig } = require("../../config/cart");
const { Product, Reservation, ReservationItem, sequelize } = require("../../models");
const { notFound } = require("../../shared/app-error");
const { evaluateLine } = require("../../shared/stock/evaluate-line");

const errors = require("./reservations.errors");

const byProductId = (a, b) => Number(a.productId) - Number(b.productId);

// SEQ-14. One statement, ordered by id, so two checkouts that share products always
// lock them in the same order and can't deadlock. At READ COMMITTED a checkout that
// waited here reads the row as the other transaction committed it.
function lockProducts(productIds, transaction) {
  return sequelize.query(
    `
    SELECT id, name, status, price, on_hand AS "onHand", reserved
    FROM   products
    WHERE  id IN (:productIds)
    ORDER  BY id
    FOR    UPDATE
    `,
    { replacements: { productIds }, type: QueryTypes.SELECT, transaction },
  );
}

// Locks one reservation. live uses the database clock, the same one the sweep uses,
// so "Buy" and the sweep can never both win.
async function lockReservation(where, transaction) {
  const [row] = await sequelize.query(
    `
    SELECT id, status, expires_at > now() AS live
    FROM   reservations
    WHERE  ${where.reservationId ? "id = :reservationId AND " : ""}user_id = :userId
           ${where.pendingOnly ? "AND status = 'pending'" : ""}
    FOR    UPDATE
    `,
    { replacements: where, type: QueryTypes.SELECT, transaction },
  );
  return row ?? null;
}

function loadReservation(reservationId, { userId, transaction } = {}) {
  return Reservation.findOne({
    where: { id: reservationId, ...(userId === undefined ? {} : { userId }) },
    include: [
      {
        model: ReservationItem,
        as: "items",
        include: [{ model: Product, as: "product", attributes: ["id", "name"] }],
      },
    ],
    order: [[{ model: ReservationItem, as: "items" }, "productId", "ASC"]],
    transaction,
  });
}

async function changeStock(items, { onHand, reserved }, transaction) {
  for (const item of [...items].sort(byProductId)) {
    await sequelize.query(
      `
      UPDATE products
      SET    on_hand = on_hand + :onHand, reserved = reserved + :reserved, updated_at = now()
      WHERE  id = :productId
      `,
      {
        replacements: { productId: item.productId, onHand: onHand * item.quantity, reserved: reserved * item.quantity },
        transaction,
      },
    );
  }
}

// Ends a pending hold without a purchase: its stock goes back on sale.
async function endHold(reservationId, status, transaction) {
  const items = await ReservationItem.findAll({ where: { reservationId }, transaction });
  await changeStock(items, { onHand: 0, reserved: -1 }, transaction);
  await Reservation.update({ status }, { where: { id: reservationId }, transaction });
}

/**
 * Holds every item, or nothing (CART-4, CART-6, CART-7).
 * items: [{ productId, quantity, expectedPriceCents }], the lines as the customer saw them.
 * Throws 409 CHECKOUT_BLOCKED listing every line that can't be held.
 */
async function reserveCart({ userId, items }, { transaction }) {
  const products = await lockProducts(
    items.map((item) => item.productId),
    transaction,
  );
  const productsById = new Map(products.map((product) => [String(product.id), product]));

  const stockBlockers = [];
  const priceBlockers = [];
  for (const item of items) {
    const product = productsById.get(String(item.productId));
    if (!product) throw notFound(`Product ${item.productId} doesn't exist.`);
    const productId = Number(item.productId);

    // The customer has no pending hold here (callers check), so heldByMe is 0.
    const { state, available, blocksCheckout } = evaluateLine(item, product);
    if (blocksCheckout) {
      stockBlockers.push(
        state === "DISCONTINUED"
          ? { productId, reason: state }
          : { productId, reason: state, requested: item.quantity, available },
      );
    } else if (product.price !== item.expectedPriceCents) {
      priceBlockers.push({
        productId,
        reason: "PRICE_CHANGED",
        expectedPriceCents: item.expectedPriceCents,
        currentPriceCents: product.price,
      });
    }
  }
  if (stockBlockers.length > 0 || priceBlockers.length > 0) {
    throw errors.checkoutBlocked([...stockBlockers, ...priceBlockers]);
  }

  await changeStock(items, { onHand: 0, reserved: 1 }, transaction);

  let reservationId;
  try {
    const [row] = await sequelize.query(
      `
      INSERT INTO reservations (user_id, status, expires_at)
      VALUES (:userId, 'pending', now() + make_interval(mins => :holdMinutes))
      RETURNING id
      `,
      { replacements: { userId, holdMinutes: cartConfig.holdMinutes }, type: QueryTypes.SELECT, transaction },
    );
    reservationId = row.id;
  } catch (error) {
    // reservations_one_pending_per_user_idx: a second checkout got past the caller's check.
    if (error instanceof UniqueConstraintError) throw errors.holdExists();
    throw error;
  }

  await ReservationItem.bulkCreate(
    items.map((item) => ({
      reservationId,
      productId: item.productId,
      quantity: item.quantity,
      unitPrice: productsById.get(String(item.productId)).price,
    })),
    { transaction },
  );
  return loadReservation(reservationId, { transaction });
}

/**
 * "Buy": turns a live hold into the order. No payment provider is involved.
 * Repeating it returns the same order, so a double-clicked "Buy" is safe.
 * Returns { reservation, confirmedNow }.
 */
async function confirmReservation({ userId, reservationId }, { transaction }) {
  const row = await lockReservation({ userId, reservationId }, transaction);
  if (!row) throw notFound();
  if (row.status === "confirmed") {
    return { reservation: await loadReservation(reservationId, { transaction }), confirmedNow: false };
  }
  // Checks expires_at itself, so a late sweep can't let an expired hold be bought.
  if (row.status !== "pending" || !row.live) {
    throw errors.reservationClosed(row.status === "pending" ? "expired" : row.status);
  }

  const items = await ReservationItem.findAll({ where: { reservationId }, transaction });
  await changeStock(items, { onHand: -1, reserved: -1 }, transaction);
  await Reservation.update({ status: "confirmed", confirmedAt: new Date() }, { where: { id: reservationId }, transaction });
  return { reservation: await loadReservation(reservationId, { transaction }), confirmedNow: true };
}

/**
 * The customer cancels. A hold past its time ends as "expired" instead. Ending an
 * ended hold changes nothing. Returns true when stock was returned.
 */
async function releaseReservation({ userId, reservationId }, { transaction }) {
  const row = await lockReservation({ userId, reservationId }, transaction);
  if (!row) throw notFound();
  if (row.status === "confirmed") throw errors.reservationConfirmed();
  if (row.status !== "pending") return false;
  await endHold(row.id, row.live ? "released" : "expired", transaction);
  return true;
}

/** The user's pending hold, if any. Used by account deletion. Returns true when one was released. */
async function releaseForUser(userId, { transaction }) {
  const row = await lockReservation({ userId, pendingOnly: true }, transaction);
  if (!row) return false;
  await endHold(row.id, row.live ? "released" : "expired", transaction);
  return true;
}

/**
 * Releases pending holds past expires_at, each in its own transaction, and returns how
 * many. SKIP LOCKED: two sweeps (API interval, M7 worker) never release the same hold,
 * and a hold that "Buy" has locked is left for "Buy" to refuse. With userId, only that
 * customer's (checkout calls this first, so their own expired hold doesn't block them).
 */
async function releaseExpired({ userId, limit = cartConfig.sweepBatchSize } = {}) {
  let released = 0;
  while (released < limit) {
    const releasedOne = await sequelize.transaction(async (transaction) => {
      const [row] = await sequelize.query(
        `
        SELECT id
        FROM   reservations
        WHERE  status = 'pending' AND expires_at <= now() ${userId === undefined ? "" : "AND user_id = :userId"}
        ORDER  BY expires_at
        LIMIT  1
        FOR    UPDATE SKIP LOCKED
        `,
        { replacements: { userId }, type: QueryTypes.SELECT, transaction },
      );
      if (!row) return false;
      await endHold(row.id, "expired", transaction);
      return true;
    });
    if (!releasedOne) break;
    released += 1;
  }
  return released;
}

/** The user's pending hold with its items, live or not (for heldByMe and the cart freeze). */
function getPendingHold(userId, { transaction } = {}) {
  return Reservation.findOne({
    where: { userId, status: "pending" },
    include: [{ model: ReservationItem, as: "items" }],
    transaction,
  });
}

/** One of the user's reservations. Someone else's is reported as missing. */
async function getReservation(userId, reservationId) {
  const reservation = await loadReservation(reservationId, { userId });
  if (!reservation) throw notFound();
  return reservation;
}

module.exports = {
  reserveCart,
  confirmReservation,
  releaseReservation,
  releaseForUser,
  releaseExpired,
  getPendingHold,
  getReservation,
};
