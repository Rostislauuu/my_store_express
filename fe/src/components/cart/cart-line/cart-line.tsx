import { CircleAlertIcon, CircleCheckIcon, TagIcon } from "lucide-react";
import { toast } from "sonner";

import { getApiErrorMessage } from "@/api/apply-server-errors";
import { useRemoveCartItem, useUpdateCartItem, type TApiCartLine } from "@/api/cart";
import { ProductImage } from "@/components/product-image";
import { QuantityStepper } from "@/components/quantity-stepper";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { cartCopy, LINE_STATE_LABEL, lineStateMessage, priceChangedMessage } from "@/shared/cart";
import { Money } from "@/shared/money";

const MAX_LINE_QUANTITY = 99;

type TCartLineProps = {
  line: TApiCartLine;
  /** While a checkout is in progress the cart is frozen. */
  readOnly: boolean;
};

// One line: its state and message, a price notice, and the action that fixes it.
// Nothing is changed for the customer: every fix is their own click.
export const CartLine = ({ line, readOnly }: TCartLineProps) => {
  const update = useUpdateCartItem();
  const remove = useRemoveCartItem();
  const isBusy = update.isPending || remove.isPending;
  const disabled = readOnly || isBusy;

  const message = lineStateMessage(line);
  const isBlocked = line.state !== "AVAILABLE";
  const isDiscontinued = line.state === "DISCONTINUED";

  // The refetch after a refusal shows the new state; the toast says why it was refused.
  const onError = (error: unknown) => toast.error(getApiErrorMessage(error));
  const setQuantity = (quantity: number) => update.mutate({ productId: line.productId, quantity }, { onError });
  const acknowledgePrice = () =>
    update.mutate({ productId: line.productId, seenPriceCents: line.priceCents }, { onError });
  const removeLine = () => remove.mutate(line.productId, { onError });

  return (
    <li
      aria-busy={isBusy}
      className={cn(
        "flex gap-3 rounded-xl border bg-card p-3 sm:gap-4 sm:p-4",
        isBlocked && "border-destructive/30",
        isDiscontinued && "bg-muted text-muted-foreground",
      )}
    >
      <ProductImage
        src={line.imageUrl}
        alt=""
        className={cn("size-12 shrink-0 sm:size-16", isDiscontinued && "opacity-60")}
      />

      <div className="flex min-w-0 flex-1 flex-col gap-2">
        <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1">
          <div className="min-w-0">
            <h2 className={cn("font-medium", isDiscontinued && "line-through")}>{line.name}</h2>
            <p className="text-sm text-muted-foreground">
              <Money cents={line.priceCents} /> each
            </p>
          </div>
          <p className="font-medium">
            <Money cents={line.lineTotalCents} />
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Badge variant={isBlocked ? "destructive" : "secondary"}>
            {isBlocked ? <CircleAlertIcon data-icon="inline-start" /> : <CircleCheckIcon data-icon="inline-start" />}
            {LINE_STATE_LABEL[line.state]}
          </Badge>
          {message && <p className="text-sm">{message}</p>}
        </div>

        {line.previousPriceCents !== null && (
          <div className="flex flex-wrap items-center gap-2 rounded-lg bg-accent px-3 py-2 text-sm text-accent-foreground">
            <TagIcon className="size-4" aria-hidden />
            <span>{priceChangedMessage(line.previousPriceCents, line.priceCents)}</span>
            {!readOnly && (
              <Button type="button" size="xs" variant="outline" disabled={disabled} onClick={acknowledgePrice}>
                {cartCopy.acknowledgePrice}
              </Button>
            )}
          </div>
        )}

        {readOnly ? (
          <p className="text-sm text-muted-foreground">Quantity: {line.quantity}</p>
        ) : (
          <div className="flex flex-wrap items-center gap-2">
            {line.state === "AVAILABLE" && (
              <QuantityStepper
                value={line.quantity}
                max={Math.min(line.available, MAX_LINE_QUANTITY)}
                disabled={disabled}
                label={`Quantity of ${line.name}`}
                onChange={setQuantity}
              />
            )}
            {line.state === "INSUFFICIENT_STOCK" && (
              <Button type="button" size="sm" disabled={disabled} onClick={() => setQuantity(line.available)}>
                {cartCopy.reduceTo(line.available)}
              </Button>
            )}
            {line.state !== "AVAILABLE" && line.state !== "INSUFFICIENT_STOCK" && (
              <span className="text-sm text-muted-foreground">Quantity: {line.quantity}</span>
            )}
            <Button type="button" size="sm" variant="ghost" disabled={disabled} onClick={removeLine}>
              {cartCopy.remove}
            </Button>
          </div>
        )}
      </div>
    </li>
  );
};
