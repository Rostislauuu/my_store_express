// [TEST-1] [TEST-3.1] One case per row of the CART_DFA 1.3 table, plus the boundaries.

const { evaluateLine } = require("../../src/shared/stock/evaluate-line");

const active = (onHand, reserved = 0) => ({ status: "active", onHand, reserved });

describe("evaluateLine()", () => {
  const cases = [
    // [description, quantity, product, heldByMe, state, available]
    ["discontinued, even with stock left", 1, { status: "discontinued", onHand: 5, reserved: 0 }, 0, "DISCONTINUED", 5],
    ["available equal to the quantity", 3, active(3), 0, "AVAILABLE", 3],
    ["available above the quantity", 2, active(10, 4), 0, "AVAILABLE", 6],
    ["available one below the quantity", 3, active(2), 0, "INSUFFICIENT_STOCK", 2],
    ["situation 1: 3 in the cart, 1 left", 3, active(1), 0, "INSUFFICIENT_STOCK", 1],
    ["zero available, all held by others", 1, active(1, 1), 0, "HELD_BY_OTHERS", 0],
    ["zero available, some held by others", 2, active(3, 3), 0, "HELD_BY_OTHERS", 0],
    ["zero available, none held", 1, active(0), 0, "OUT_OF_STOCK", 0],
    ["the customer's own hold doesn't block them", 1, active(1, 1), 1, "AVAILABLE", 1],
    ["own hold plus others' holds", 2, active(5, 5), 2, "AVAILABLE", 2],
    ["own hold, others hold the rest", 3, active(3, 3), 1, "INSUFFICIENT_STOCK", 1],
    ["own hold of a product now out of stock by others", 2, active(2, 2), 0, "HELD_BY_OTHERS", 0],
  ];

  for (const [description, quantity, product, heldByMe, state, available] of cases) {
    it(`${description} → ${state}`, () => {
      const result = evaluateLine({ quantity }, product, heldByMe);
      expect(result).to.deep.equal({ state, available, blocksCheckout: state !== "AVAILABLE" });
    });
  }

  it("never reports negative availability", () => {
    expect(evaluateLine({ quantity: 1 }, active(1, 1), 0).available).to.equal(0);
  });
});
