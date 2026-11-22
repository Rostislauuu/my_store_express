import { CircleCheckIcon } from "lucide-react";
import { Link, Navigate, useParams } from "react-router";

import { useReservation } from "@/api/reservations";
import { ReservationItems } from "@/components/reservation-items";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { cartCopy } from "@/shared/cart";
import { DateTime } from "@/shared/date-time";
import { QueryState } from "@/shared/query-state";

export const OrderPage = () => {
  const { reservationId = "" } = useParams();
  const reservation = useReservation(reservationId);

  return (
    <main className="mx-auto flex w-full max-w-2xl flex-col gap-6 px-4 py-8 sm:py-12">
      <h1 className="text-2xl font-semibold">Your order</h1>
      <QueryState query={reservation} errorMessage="We couldn't find this order.">
        {(order) =>
          // Not bought (still held, expired, cancelled): the checkout page explains which.
          order.status !== "confirmed" || !order.confirmedAt ? (
            <Navigate to={`/checkout/${order.id}`} replace />
          ) : (
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <CircleCheckIcon className="size-5" aria-hidden />
                  {cartCopy.orderConfirmed}
                </CardTitle>
                <CardDescription>
                  Placed <DateTime value={order.confirmedAt} />
                </CardDescription>
              </CardHeader>
              <CardContent>
                <ReservationItems reservation={order} />
              </CardContent>
              <CardFooter>
                <Button asChild variant="outline">
                  <Link to="/">Keep shopping</Link>
                </Button>
              </CardFooter>
            </Card>
          )
        }
      </QueryState>
    </main>
  );
};
