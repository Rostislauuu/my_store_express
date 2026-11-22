// Cart and checkout constants from CART_DFA.md. Plain values, so tests can override them.
const { env } = require("./env");

const MINUTE = 60 * 1000;

const cartConfig = {
  holdMinutes: env.cart.holdMinutes,
  sweepMs: env.cart.sweepMs,
  // Per line, and the CHECK on cart_items.quantity.
  maxLineQuantity: 99,
  maxLines: 50,
  // At most this many holds the sweep releases in one run, so one run stays short.
  sweepBatchSize: 100,
  // Per user, so one customer can't keep grabbing stock (CART_DFA 1.5).
  checkoutRateLimit: { windowMs: 15 * MINUTE, limit: 20 },
};

module.exports = { cartConfig };
