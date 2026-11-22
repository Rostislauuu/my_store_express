const { conflict } = require("../../shared/app-error");

// items: one entry per line that can't be held. Stock and status reasons come first,
// then PRICE_CHANGED, because those need the customer's action first (CART_DFA 7).
const checkoutBlocked = (items) =>
  conflict("CHECKOUT_BLOCKED", "Some items can't be held. Nothing was reserved.", { items });

const reservationClosed = (status) =>
  conflict("RESERVATION_CLOSED", "This checkout has ended, so nothing was bought.", { status });

const reservationConfirmed = () =>
  conflict("RESERVATION_CONFIRMED", "This order is already confirmed and can't be cancelled.");

// The partial unique index caught a second pending hold for the same customer.
const holdExists = () =>
  conflict("CHECKOUT_IN_PROGRESS", "You already have a checkout in progress. Finish or cancel it first.");

module.exports = { checkoutBlocked, reservationClosed, reservationConfirmed, holdExists };
