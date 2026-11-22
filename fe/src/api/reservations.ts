import { queryOptions, useMutation, useQuery } from "@tanstack/react-query";
import { isAxiosError } from "axios";

import { refreshCart } from "./cart";
import { apiClient } from "./client";
import { queryClient } from "./query-client";

// A checkout hold, or an order once confirmed (CART_DFA section 7). There's no
// payment provider: "Buy" confirms the hold and nothing is charged.

const BASE_PATH = "/api/v1/reservations";

/** pending is a live hold. A pending hold past expiresAt comes back as expired. */
export type TReservationStatus = "pending" | "confirmed" | "expired" | "released";

export type TApiReservationItem = {
  productId: number;
  name: string;
  quantity: number;
  /** Locked at checkout. */
  unitPriceCents: number;
  lineTotalCents: number;
};

export type TApiReservation = {
  id: string;
  status: TReservationStatus;
  items: TApiReservationItem[];
  totalCents: number;
  expiresAt: string;
  confirmedAt: string | null;
  createdAt: string;
  serverNow: string;
};

export const reservationKeys = {
  all: ["reservations"] as const,
  detail: (id: string) => ["reservations", id] as const,
};

export const fetchReservation = (id: string) =>
  apiClient.get<{ reservation: TApiReservation }>(`${BASE_PATH}/${id}`).then(({ data }) => data.reservation);

export const confirmReservation = (id: string) =>
  apiClient.post<{ reservation: TApiReservation }>(`${BASE_PATH}/${id}/confirm`).then(({ data }) => data.reservation);

export const releaseReservation = (id: string) => apiClient.post(`${BASE_PATH}/${id}/release`).then(() => undefined);

// A 404 (missing, malformed or someone else's) won't change on a retry.
const retryUnlessClientError = (failureCount: number, error: unknown) => {
  const status = isAxiosError(error) ? error.response?.status : undefined;
  return !(status && status < 500) && failureCount < 2;
};

export const reservationQueryOptions = (id: string) =>
  queryOptions({
    queryKey: reservationKeys.detail(id),
    queryFn: () => fetchReservation(id),
    // The hold's status and the countdown's serverNow must be fresh.
    staleTime: 0,
    retry: retryUnlessClientError,
  });

export const useReservation = (id: string) => useQuery(reservationQueryOptions(id));

// A hold ending or becoming an order changes the cart too (lines deleted, cart unfrozen).
const refreshAfterHoldChange = (id: string) =>
  Promise.all([refreshCart(), queryClient.invalidateQueries({ queryKey: reservationKeys.detail(id) })]);

export const useConfirmReservation = () =>
  useMutation({
    mutationFn: confirmReservation,
    onSuccess: (reservation) => queryClient.setQueryData(reservationKeys.detail(reservation.id), reservation),
    onSettled: (_data, _error, id) => refreshAfterHoldChange(id),
  });

export const useReleaseReservation = () =>
  useMutation({
    mutationFn: releaseReservation,
    onSettled: (_data, _error, id) => refreshAfterHoldChange(id),
  });
