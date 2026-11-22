// JSON shapes from CART_DFA section 7. Ids as numbers (pg returns bigint as a string),
// the reservation id as a string, prices in cents, and serverNow on both so fe's
// countdown never depends on the browser clock.
const { productImageUrls } = require("../../shared/images/image-urls");

const sum = (values) => values.reduce((total, value) => total + value, 0);

function toCartLine({ line, product, state, available }) {
  return {
    productId: Number(line.productId),
    name: product.name,
    // The cover's thumbnail, or null when the product has no picture.
    imageUrl: product.cover ? productImageUrls(product.cover.storageKey).thumbUrl : null,
    quantity: line.quantity,
    priceCents: product.price,
    previousPriceCents: line.lastSeenPrice === product.price ? null : line.lastSeenPrice,
    lineTotalCents: product.price * line.quantity,
    available,
    state,
  };
}

function toCartView({ items, activeCheckout, serverNow }) {
  const lines = items.map(toCartLine);
  return {
    items: lines,
    itemCount: sum(lines.map((line) => line.quantity)),
    subtotalCents: sum(lines.map((line) => line.lineTotalCents)),
    canCheckout: lines.length > 0 && items.every((item) => !item.blocksCheckout) && !activeCheckout,
    activeCheckout: activeCheckout
      ? { reservationId: activeCheckout.reservationId, expiresAt: activeCheckout.expiresAt.toISOString() }
      : null,
    serverNow: serverNow.toISOString(),
  };
}

function toReservationView(reservation, now = new Date()) {
  const items = reservation.items.map((item) => ({
    productId: Number(item.productId),
    name: item.product?.name ?? null,
    quantity: item.quantity,
    unitPriceCents: item.unitPrice,
    lineTotalCents: item.unitPrice * item.quantity,
  }));
  return {
    id: reservation.id,
    status: reservation.effectiveStatus(now),
    items,
    totalCents: sum(items.map((item) => item.lineTotalCents)),
    expiresAt: reservation.expiresAt.toISOString(),
    confirmedAt: reservation.confirmedAt?.toISOString() ?? null,
    createdAt: reservation.createdAt.toISOString(),
    serverNow: now.toISOString(),
  };
}

module.exports = { toCartView, toReservationView };
