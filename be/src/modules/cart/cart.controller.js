// Thin handlers: read req.valid, call the service, shape the response.
const cartService = require("./cart.service");
const { toCartView, toReservationView } = require("./cart.serializer");

async function getCart(req, res) {
  res.json({ cart: toCartView(await cartService.getCart(req.user.id)) });
}

async function addItem(req, res) {
  const { productId, quantity } = req.valid;
  await cartService.addItem(req.user.id, { productId, quantity });
  res.status(204).end();
}

async function updateItem(req, res) {
  const { quantity, seenPriceCents } = req.valid;
  await cartService.updateItem(req.user.id, req.params.productId, { quantity, seenPriceCents });
  res.status(204).end();
}

async function removeItem(req, res) {
  await cartService.removeItem(req.user.id, req.params.productId);
  res.status(204).end();
}

async function checkout(req, res) {
  // Only the three known fields of each line go on.
  const items = req.valid.items.map(({ productId, quantity, expectedPriceCents }) => ({
    productId,
    quantity,
    expectedPriceCents,
  }));
  const reservation = await cartService.checkout(req.user.id, items);
  res.status(201).json({ reservation: toReservationView(reservation) });
}

async function getReservation(req, res) {
  const reservation = await cartService.getReservation(req.user.id, req.params.id);
  res.json({ reservation: toReservationView(reservation) });
}

async function confirm(req, res) {
  const reservation = await cartService.confirm(req.user.id, req.params.id);
  res.json({ reservation: toReservationView(reservation) });
}

async function release(req, res) {
  await cartService.cancel(req.user.id, req.params.id);
  res.status(204).end();
}

module.exports = { getCart, addItem, updateItem, removeItem, checkout, getReservation, confirm, release };
