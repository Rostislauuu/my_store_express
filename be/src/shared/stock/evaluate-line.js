// The one rule for what a cart line can do right now (CART_DFA 1.3). GET /cart and
// checkout both call it, so the cart view and the checkout can't disagree.
// Pure: no database, no clock. Tested as a decision table (TEST-1).

const LINE_STATES = ["AVAILABLE", "INSUFFICIENT_STOCK", "HELD_BY_OTHERS", "OUT_OF_STOCK", "DISCONTINUED"];

/**
 * @param {{ quantity: number }} line
 * @param {{ status: string, onHand: number, reserved: number }} product
 * @param {number} heldByMe This product's quantity in the customer's own pending hold.
 *   Without it, customers would see their own hold as "reserved by another customer".
 * @returns {{ state: string, available: number, blocksCheckout: boolean }}
 */
function evaluateLine({ quantity }, { status, onHand, reserved }, heldByMe = 0) {
  const available = Math.max(0, onHand - reserved + heldByMe);
  const result = (state) => ({ state, available, blocksCheckout: state !== "AVAILABLE" });

  if (status === "discontinued") return result("DISCONTINUED");
  if (available >= quantity) return result("AVAILABLE");
  if (available > 0) return result("INSUFFICIENT_STOCK");
  if (reserved - heldByMe > 0) return result("HELD_BY_OTHERS");
  return result("OUT_OF_STOCK");
}

module.exports = { evaluateLine, LINE_STATES };
