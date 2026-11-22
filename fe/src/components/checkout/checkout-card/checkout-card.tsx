import { useState } from "react";
import { ClockIcon } from "lucide-react";
import { Link, Navigate, useNavigate } from "react-router";
import { toast } from "sonner";

import { getApiErrorMessage } from "@/api/apply-server-errors";
import { getCartApiError, refreshCart } from "@/api/cart";
import { useConfirmReservation, useReleaseReservation, type TApiReservation } from "@/api/reservations";
import { HoldCountdown } from "@/components/hold-countdown";
import { ReservationItems } from "@/components/reservation-items";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { cartCopy } from "@/shared/cart";

type TCheckoutCardProps = { reservation: TApiReservation };

// A live hold: the locked items and total, the time left, "Buy" and "Cancel".
// There's no payment form: "Buy" confirms the hold, and that's the order.
export const CheckoutCard = ({ reservation }: TCheckoutCardProps) => {
  const navigate = useNavigate();
  const confirm = useConfirmReservation();
  const release = useReleaseReservation();
  // The countdown reached 0 before the server said so.
  const [timedOut, setTimedOut] = useState(false);

  if (reservation.status === "confirmed") {
    return <Navigate to={`/orders/${reservation.id}`} replace />;
  }

  if (timedOut || reservation.status !== "pending") {
    return (
      <Card>
        <CardHeader>
          <CardTitle>{reservation.status === "released" ? "Checkout cancelled" : "Hold expired"}</CardTitle>
          <CardDescription>
            {reservation.status === "released" ? cartCopy.holdCancelled : cartCopy.holdExpired}
          </CardDescription>
        </CardHeader>
        <CardFooter>
          <Button asChild>
            <Link to="/cart">{cartCopy.backToCart}</Link>
          </Button>
        </CardFooter>
      </Card>
    );
  }

  const isBusy = confirm.isPending || release.isPending;

  const handleBuy = () =>
    confirm.mutate(reservation.id, {
      onSuccess: (order) => navigate(`/orders/${order.id}`, { replace: true }),
      onError: (error) => {
        // RESERVATION_CLOSED: the refetched reservation reads expired and this card says so.
        if (getCartApiError(error)?.code !== "RESERVATION_CLOSED") toast.error(getApiErrorMessage(error));
      },
    });

  const handleCancel = () =>
    release.mutate(reservation.id, {
      onSuccess: () => navigate("/cart"),
      onError: (error) => toast.error(getApiErrorMessage(error)),
    });

  const handleExpire = () => {
    setTimedOut(true);
    refreshCart();
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>{cartCopy.heldTitle}</CardTitle>
        <CardDescription className="flex items-center gap-2">
          <ClockIcon className="size-4" aria-hidden />
          <HoldCountdown expiresAt={reservation.expiresAt} serverNow={reservation.serverNow} onExpire={handleExpire} />
        </CardDescription>
      </CardHeader>
      <CardContent>
        <ReservationItems reservation={reservation} />
      </CardContent>
      <CardFooter className="flex flex-col items-stretch gap-3">
        <p className="text-sm text-muted-foreground">{cartCopy.noPayment}</p>
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button type="button" variant="outline" disabled={isBusy} onClick={handleCancel}>
            {cartCopy.cancelCheckout}
          </Button>
          <Button type="button" size="lg" disabled={isBusy} onClick={handleBuy}>
            {confirm.isPending ? cartCopy.buying : cartCopy.buy}
          </Button>
        </div>
      </CardFooter>
    </Card>
  );
};
