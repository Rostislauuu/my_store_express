const { cartConfig } = require("../../config/cart");
const { conflict, fieldError } = require("../../shared/app-error");

// A live hold freezes the cart until it's bought, cancelled or expired.
const checkoutInProgress = (reservationId) =>
  conflict("CHECKOUT_IN_PROGRESS", "Finish or cancel your checkout first.", { reservationId });

const cartChanged = () =>
  conflict("CART_CHANGED", "Your cart changed in another tab. Check it and try again.");

const cartFull = () =>
  conflict("CART_FULL", `Your cart can hold up to ${cartConfig.maxLines} different products.`, {
    maxLines: cartConfig.maxLines,
  });

const insufficientStock = ({ available, inCart }) =>
  conflict(
    "INSUFFICIENT_STOCK",
    available > 0 ? `Only ${available} left.` : "Out of stock.",
    { available, inCart },
  );

const productUnavailable = () => conflict("PRODUCT_UNAVAILABLE", "This product is no longer sold.");

// "Got it" for a price that has moved again since the page rendered.
const priceChanged = (currentPriceCents) =>
  conflict("PRICE_CHANGED", "The price changed again. Check the new price.", { currentPriceCents });

const tooManyOfProduct = () =>
  fieldError(
    400,
    "VALIDATION_FAILED",
    "quantity",
    `You can have up to ${cartConfig.maxLineQuantity} of a product in your cart.`,
  );

module.exports = {
  checkoutInProgress,
  cartChanged,
  cartFull,
  insufficientStock,
  productUnavailable,
  priceChanged,
  tooManyOfProduct,
};
