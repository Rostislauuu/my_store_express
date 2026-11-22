import type { TCartApiError } from "@/api/cart";

// What a product card says when the server refuses "Add to cart" (ITEMS_DFA 3.5). Cart
// wording, so it lives next to the cart line copy (guide 7.1).

export type TAddToCartRefusal = {
  text: string;
  /** A place that fixes it, such as the checkout in progress. */
  link?: { to: string; label: string };
  /** The card's stock or status is out of date: refetch the list. */
  staleProduct: boolean;
};

export const addToCartCopy = {
  add: "Add to cart",
  adding: "Adding…",
  outOfStock: "Out of stock",
  discontinued: "No longer sold",
  added: (name: string, quantity = 1) =>
    quantity > 1 ? `Added ${quantity} × ${name} to your cart` : `Added ${name} to your cart`,
  /** The product page, when the cart already holds everything that can be added. */
  allInCart: (available: number) =>
    available === 1 ? "The last one is already in your cart." : `All ${available} left are already in your cart.`,
  mostPerItem: (max: number) => `You already have ${max}, the most one cart can hold of an item.`,
  viewCart: "View cart",
};

/** null when the error isn't a known cart refusal: the caller shows the API's own message. */
export const addToCartRefusal = (error: TCartApiError | undefined): TAddToCartRefusal | null => {
  switch (error?.code) {
    case "INSUFFICIENT_STOCK": {
      const available = error.available ?? 0;
      const inCart = error.inCart ?? 0;
      if (available <= 0) return { text: "Out of stock.", staleProduct: true };
      if (inCart >= available) {
        return { text: addToCartCopy.allInCart(available), staleProduct: true };
      }
      return { text: `Only ${available} left.`, staleProduct: true };
    }
    case "PRODUCT_UNAVAILABLE":
      return { text: "No longer sold.", staleProduct: true };
    case "NOT_FOUND":
      return { text: "This item is no longer available.", staleProduct: true };
    case "CHECKOUT_IN_PROGRESS":
      return {
        text: "Finish or cancel your checkout first.",
        link: error.reservationId ? { to: `/checkout/${error.reservationId}`, label: "Go to checkout" } : undefined,
        staleProduct: false,
      };
    case "CART_FULL":
      return { text: `Your cart is full: it holds up to ${error.maxLines ?? 50} different items.`, staleProduct: false };
    case "VALIDATION_FAILED":
      // The only field add-to-cart can fail on from a card or the product page is the total quantity.
      return { text: "You can have at most 99 of one item in your cart.", staleProduct: false };
    default:
      return null;
  }
};
