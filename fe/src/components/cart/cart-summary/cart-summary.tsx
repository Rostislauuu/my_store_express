import { useState } from "react";
import { CircleAlertIcon } from "lucide-react";
import { useNavigate } from "react-router";

import { getApiErrorMessage } from "@/api/apply-server-errors";
import { getCartApiError, useCheckout, type TApiCart } from "@/api/cart";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { cartCopy, checkoutBlockedMessage, LINE_STATE_LABEL } from "@/shared/cart";
import { Money } from "@/shared/money";

type TNotice = { title: string; description: string };

type TCartSummaryProps = { cart: TApiCart };

// Subtotal and the Checkout button. The button is disabled with the reasons listed
// while canCheckout is false, but that's only a convenience: the server decides, and
// every refusal is explained here and on the lines, never as a generic toast.
export const CartSummary = ({ cart }: TCartSummaryProps) => {
  const navigate = useNavigate();
  const checkoutMutation = useCheckout();
  const [notice, setNotice] = useState<TNotice | null>(null);

  const blockedLines = cart.items.filter((line) => line.state !== "AVAILABLE");
  // Names as they were on screen at the click, for the alert.
  const nameOf = (productId: number) => cart.items.find((line) => line.productId === productId)?.name ?? "An item";

  const handleCheckout = () => {
    setNotice(null);
    // Exactly what's rendered: each line's quantity and the price it shows.
    const items = cart.items.map(({ productId, quantity, priceCents }) => ({
      productId,
      quantity,
      expectedPriceCents: priceCents,
    }));
    checkoutMutation.mutate(items, {
      onSuccess: (reservation) => navigate(`/checkout/${reservation.id}`),
      onError: (error) => {
        const apiError = getCartApiError(error);
        if (apiError?.code === "CHECKOUT_BLOCKED") {
          setNotice({ title: cartCopy.blockedTitle, description: checkoutBlockedMessage(apiError.items ?? [], nameOf) });
        } else if (apiError?.code === "CART_CHANGED") {
          setNotice({ title: cartCopy.cartChangedTitle, description: cartCopy.cartChanged });
        } else if (apiError?.code === "CHECKOUT_IN_PROGRESS" && apiError.reservationId) {
          navigate(`/checkout/${apiError.reservationId}`);
        } else {
          setNotice({ title: cartCopy.blockedTitle, description: getApiErrorMessage(error) });
        }
      },
    });
  };

  const reasons = [
    ...(cart.activeCheckout ? [cartCopy.inProgressReason] : []),
    ...blockedLines.map((line) => `${line.name}: ${LINE_STATE_LABEL[line.state]}`),
  ];

  return (
    <Card className="h-fit lg:sticky lg:top-20">
      <CardHeader>
        <CardTitle>Summary</CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <dl className="flex items-center justify-between">
          <dt className="text-muted-foreground">
            Subtotal ({cart.itemCount} {cart.itemCount === 1 ? "item" : "items"})
          </dt>
          <dd className="text-lg font-semibold">
            <Money cents={cart.subtotalCents} />
          </dd>
        </dl>

        {notice && (
          <Alert variant="destructive">
            <CircleAlertIcon />
            <AlertTitle>{notice.title}</AlertTitle>
            <AlertDescription>{notice.description}</AlertDescription>
          </Alert>
        )}

        {!cart.canCheckout && reasons.length > 0 && (
          <div className="flex flex-col gap-1 text-sm">
            <p className="font-medium">{cartCopy.resolveFirst}</p>
            <ul className="ml-4 list-disc text-muted-foreground">
              {reasons.map((reason) => (
                <li key={reason}>{reason}</li>
              ))}
            </ul>
          </div>
        )}
      </CardContent>
      <CardFooter className="flex flex-col items-stretch gap-2">
        <Button
          type="button"
          size="lg"
          disabled={!cart.canCheckout || checkoutMutation.isPending}
          onClick={handleCheckout}
        >
          {checkoutMutation.isPending ? cartCopy.checkingOut : cartCopy.checkout}
        </Button>
        <p className="text-center text-xs text-muted-foreground">{cartCopy.holdNote}</p>
      </CardFooter>
    </Card>
  );
};
