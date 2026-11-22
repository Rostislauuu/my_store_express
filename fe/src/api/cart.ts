import { queryOptions, useMutation, useQuery } from "@tanstack/react-query";
import { isAxiosError } from "axios";

import { apiClient } from "./client";
import { queryClient } from "./query-client";
import type { TApiReservation, TReservationStatus } from "./reservations";

// Shapes from .docs/CART_DFA.md section 7. Prices are integer cents.

const BASE_PATH = "/api/v1/cart";

export type TCartLineState = "AVAILABLE" | "INSUFFICIENT_STOCK" | "HELD_BY_OTHERS" | "OUT_OF_STOCK" | "DISCONTINUED";

export type TApiCartLine = {
  productId: number;
  name: string;
  imageUrl: string | null;
  quantity: number;
  priceCents: number;
  /** The price the customer last saw, when it differs from the current one. */
  previousPriceCents: number | null;
  lineTotalCents: number;
  /** What this customer can buy now, their own hold included. */
  available: number;
  state: TCartLineState;
};

export type TApiActiveCheckout = { reservationId: string; expiresAt: string };

export type TApiCart = {
  items: TApiCartLine[];
  itemCount: number;
  subtotalCents: number;
  canCheckout: boolean;
  /** Set while a hold is live: the cart is read-only until it ends. */
  activeCheckout: TApiActiveCheckout | null;
  serverNow: string;
};

export type TCheckoutBlockReason = Exclude<TCartLineState, "AVAILABLE"> | "PRICE_CHANGED";

export type TCheckoutBlockedItem = {
  productId: number;
  reason: TCheckoutBlockReason;
  requested?: number;
  available?: number;
  expectedPriceCents?: number;
  currentPriceCents?: number;
};

/** The API's error shape, with the details cart and checkout conflicts carry. */
export type TCartApiError = {
  code: string;
  message: string;
  items?: TCheckoutBlockedItem[];
  reservationId?: string;
  available?: number;
  inCart?: number;
  maxLines?: number;
  currentPriceCents?: number;
  status?: TReservationStatus;
};

export const getCartApiError = (error: unknown) =>
  isAxiosError<{ error?: TCartApiError }>(error) ? error.response?.data?.error : undefined;

export const cartKeys = {
  all: ["cart"] as const,
};

export const fetchCart = () => apiClient.get<{ cart: TApiCart }>(BASE_PATH).then(({ data }) => data.cart);

// Never cached: a customer coming back to an old tab must see the current state.
export const cartQueryOptions = queryOptions({
  queryKey: cartKeys.all,
  queryFn: fetchCart,
  staleTime: 0,
  refetchOnWindowFocus: true,
});

/** The cart needs a session, so pass enabled: false while signed out. */
export const useCart = ({ enabled = true }: { enabled?: boolean } = {}) => useQuery({ ...cartQueryOptions, enabled });

export const refreshCart = () => queryClient.invalidateQueries({ queryKey: cartKeys.all });

export type TAddCartItemBody = { productId: number; quantity: number };
export type TUpdateCartItemBody = { productId: number; quantity?: number; seenPriceCents?: number };
export type TCheckoutItem = { productId: number; quantity: number; expectedPriceCents: number };

export const addCartItem = (body: TAddCartItemBody) =>
  apiClient.post(`${BASE_PATH}/items`, body).then(() => undefined);

export const updateCartItem = ({ productId, ...body }: TUpdateCartItemBody) =>
  apiClient.patch(`${BASE_PATH}/items/${productId}`, body).then(() => undefined);

export const removeCartItem = (productId: number) =>
  apiClient.delete(`${BASE_PATH}/items/${productId}`).then(() => undefined);

/** items: exactly the lines on screen, each with the price that was rendered. */
export const checkout = (items: TCheckoutItem[]) =>
  apiClient
    .post<{ reservation: TApiReservation }>(`${BASE_PATH}/checkout`, { items })
    .then(({ data }) => data.reservation);

// Never optimistic: only the server decides the result, so every mutation refetches
// the cart afterwards, after a refusal (409) too. The mutation stays pending until
// the fresh cart is in, so the screen never shows the old state as the new one.
export const useAddToCart = () => useMutation({ mutationFn: addCartItem, onSettled: refreshCart });
export const useUpdateCartItem = () => useMutation({ mutationFn: updateCartItem, onSettled: refreshCart });
export const useRemoveCartItem = () => useMutation({ mutationFn: removeCartItem, onSettled: refreshCart });
export const useCheckout = () => useMutation({ mutationFn: checkout, onSettled: refreshCart });
