import { useParams } from "react-router";

import { useReservation } from "@/api/reservations";
import { CheckoutCard } from "@/components/checkout/checkout-card";
import { QueryState } from "@/shared/query-state";

export const CheckoutPage = () => {
  const { reservationId = "" } = useParams();
  const reservation = useReservation(reservationId);

  return (
    <main className="mx-auto flex w-full max-w-2xl flex-col gap-6 px-4 py-8 sm:py-12">
      <h1 className="text-2xl font-semibold">Checkout</h1>
      <QueryState query={reservation} errorMessage="We couldn't find this checkout.">
        {(data) => <CheckoutCard reservation={data} />}
      </QueryState>
    </main>
  );
};
