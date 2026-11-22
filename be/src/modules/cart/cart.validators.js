// Built only from middleware/fields.js: numbers must be JSON numbers, and lists are
// checked as a whole before their elements.
const { cartConfig } = require("../../config/cart");
const { bodyAnyOf, bodyArray, bodyInt } = require("../../middleware/fields");

const productId = (field) => bodyInt(field, { label: "Product id", min: 1, max: Number.MAX_SAFE_INTEGER });
const quantity = (field, { optional = false } = {}) =>
  bodyInt(field, { label: "Quantity", min: 1, max: cartConfig.maxLineQuantity, optional });
const priceCents = (field, label, { optional = false } = {}) => bodyInt(field, { label, min: 0, optional });

const addItemRules = [productId("productId"), quantity("quantity")];

const updateItemRules = [
  quantity("quantity", { optional: true }),
  priceCents("seenPriceCents", "Seen price", { optional: true }),
  bodyAnyOf(["quantity", "seenPriceCents"], { message: "Send a quantity, a seen price, or both" }),
];

// Exactly the lines on screen, each with the price that was rendered.
const checkoutRules = [
  bodyArray("items", { label: "items", min: 1, max: cartConfig.maxLines, uniqueBy: "productId" }),
  productId("items.*.productId"),
  quantity("items.*.quantity"),
  priceCents("items.*.expectedPriceCents", "Expected price"),
];

module.exports = { addItemRules, updateItemRules, checkoutRules };
