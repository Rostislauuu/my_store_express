import type { TApiReservation } from "@/api/reservations";
import { Separator } from "@/components/ui/separator";
import { Money } from "@/shared/money";

type TReservationItemsProps = { reservation: TApiReservation };

// The items of a hold or an order, at the prices locked at checkout, and the total.
export const ReservationItems = ({ reservation }: TReservationItemsProps) => (
  <div className="flex flex-col gap-3">
    <ul className="flex flex-col gap-3">
      {reservation.items.map((item) => (
        <li key={item.productId} className="flex items-start justify-between gap-4">
          <div className="min-w-0">
            <p className="font-medium">{item.name}</p>
            <p className="text-sm text-muted-foreground">
              {item.quantity} × <Money cents={item.unitPriceCents} />
            </p>
          </div>
          <p className="font-medium">
            <Money cents={item.lineTotalCents} />
          </p>
        </li>
      ))}
    </ul>
    <Separator />
    <dl className="flex items-center justify-between">
      <dt className="font-medium">Total</dt>
      <dd className="text-lg font-semibold">
        <Money cents={reservation.totalCents} />
      </dd>
    </dl>
  </div>
);
