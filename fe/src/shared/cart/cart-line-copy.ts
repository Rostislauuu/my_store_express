import type { TApiCartLine, TCartLineState, TCheckoutBlockedItem } from "@/api/cart";
import { formatMoney } from "@/shared/money";

// All cart wording in one file (guide 7.1). The line states and the checkout reasons
// share it, so a line and a refused checkout always say the same thing.

/** A short label for each state, always shown as text: status is never colour alone. */
export const LINE_STATE_LABEL: Record<TCartLineState, string> = {
  AVAILABLE: "In stock",
  INSUFFICIENT_STOCK: "Not enough stock",
  HELD_BY_OTHERS: "Reserved by someone else",
  OUT_OF_STOCK: "Out of stock",
  DISCONTINUED: "No longer sold",
};

/** What the line says under its name, or null when there's nothing to fix. */
export const lineStateMessage = ({ state, available, quantity }: Pick<TApiCartLine, "state" | "available" | "quantity">) => {
  switch (state) {
    case "INSUFFICIENT_STOCK":
      return `Only ${available} left. You have ${quantity} in your cart.`;
    case "HELD_BY_OTHERS":
      return "Reserved by another customer. It may come back within 15 minutes.";
    case "OUT_OF_STOCK":
      return "Out of stock. Remove it to check out.";
    case "DISCONTINUED":
      return "No longer sold. Remove it to check out.";
    default:
      return null;
  }
};

export const priceChangedMessage = (previousCents: number, currentCents: number) =>
  `Price changed from ${formatMoney(previousCents)} to ${formatMoney(currentCents)}.`;

const listNames = (names: string[]) => [...new Set(names)].join(", ");

/**
 * The alert after a refused checkout. The refetched lines then show each reason,
 * so this names the products and says what to do.
 */
export const checkoutBlockedMessage = (items: TCheckoutBlockedItem[], nameOf: (productId: number) => string) => {
  const stock = items.filter((item) => item.reason !== "PRICE_CHANGED").map((item) => nameOf(item.productId));
  const prices = items.filter((item) => item.reason === "PRICE_CHANGED").map((item) => nameOf(item.productId));
  const parts = [];
  if (stock.length > 0) parts.push(`Some items can't be held: ${listNames(stock)}. Fix them below.`);
  if (prices.length > 0) {
    parts.push(`Prices changed for: ${listNames(prices)}. Check the new prices and click Checkout again.`);
  }
  return parts.join(" ");
};

export const cartCopy = {
  emptyTitle: "Your cart is empty",
  emptyAction: "Browse the store",
  reduceTo: (quantity: number) => `Reduce to ${quantity}`,
  remove: "Remove",
  acknowledgePrice: "Got it",
  checkout: "Checkout",
  checkingOut: "Holding your items…",
  resolveFirst: "You can't check out yet:",
  inProgressReason: "A checkout is already in progress.",
  holdNote: "Checkout holds your items for 15 minutes.",
  blockedTitle: "Nothing was reserved",
  cartChangedTitle: "Your cart changed",
  cartChanged: "Your cart changed in another tab. Check it and try again.",
  inProgressTitle: "Checkout in progress",
  inProgress: "Your items are held for you, and your cart is locked until you buy or cancel.",
  continueCheckout: "Continue checkout",
  cancelCheckout: "Cancel checkout",
  heldTitle: "Your items are held",
  noPayment: "There's no payment step: clicking Buy places the order.",
  buy: "Buy",
  buying: "Placing your order…",
  holdExpired: "Your hold expired, so nothing was bought.",
  holdCancelled: "You cancelled this checkout, so nothing was bought.",
  backToCart: "Back to cart",
  orderConfirmed: "Order confirmed",
};
