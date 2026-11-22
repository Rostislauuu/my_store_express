import { ClockIcon } from "lucide-react";
import { Link } from "react-router";
import { toast } from "sonner";

import { getApiErrorMessage } from "@/api/apply-server-errors";
import { refreshCart, type TApiActiveCheckout } from "@/api/cart";
import { useReleaseReservation } from "@/api/reservations";
import { HoldCountdown } from "@/components/hold-countdown";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { cartCopy } from "@/shared/cart";

type TCheckoutInProgressProps = {
  activeCheckout: TApiActiveCheckout;
  /** From the same cart response as activeCheckout. */
  serverNow: string;
};

// The cart is frozen while a hold is live. This says so, shows the time left, and
// offers the two ways out: finish the checkout, or cancel it to edit the cart.
export const CheckoutInProgress = ({ activeCheckout, serverNow }: TCheckoutInProgressProps) => {
  const release = useReleaseReservation();

  const handleCancel = () =>
    release.mutate(activeCheckout.reservationId, {
      onSuccess: () => toast.success("Checkout cancelled. Your cart is editable again."),
      onError: (error) => toast.error(getApiErrorMessage(error)),
    });

  return (
    <Alert>
      <ClockIcon />
      <AlertTitle className="flex flex-wrap items-center gap-x-2">
        {cartCopy.inProgressTitle}
        {/* At 0 the cart refetches and unfreezes. */}
        <HoldCountdown expiresAt={activeCheckout.expiresAt} serverNow={serverNow} onExpire={refreshCart} />
      </AlertTitle>
      <AlertDescription className="flex flex-col items-start gap-3">
        <p>{cartCopy.inProgress}</p>
        <div className="flex flex-wrap gap-2">
          <Button asChild size="sm">
            <Link to={`/checkout/${activeCheckout.reservationId}`}>{cartCopy.continueCheckout}</Link>
          </Button>
          <Button type="button" size="sm" variant="outline" disabled={release.isPending} onClick={handleCancel}>
            {cartCopy.cancelCheckout}
          </Button>
        </div>
      </AlertDescription>
    </Alert>
  );
};
