import { CircleAlertIcon, CircleCheckIcon, CircleSlashIcon } from "lucide-react";

import type { TApiProduct } from "@/api/products";
import { cn } from "@/lib/utils";
import { stockLabel, stockLevel, type TStockLevel } from "@/shared/products";

const STOCK_ICON: Record<TStockLevel, typeof CircleCheckIcon> = {
  in: CircleCheckIcon,
  low: CircleAlertIcon,
  out: CircleSlashIcon,
  discontinued: CircleSlashIcon,
};

type TStockStatusProps = {
  product: Pick<TApiProduct, "status" | "available">;
  className?: string;
};

// "In stock", "Only 3 left", "Out of stock" or "No longer sold", with an icon: never colour alone
// (ITEMS_DFA 1.4). On product cards and the product page.
export const StockStatus = ({ product, className }: TStockStatusProps) => {
  const level = stockLevel(product);
  const Icon = STOCK_ICON[level];
  const isUnavailable = level === "discontinued" || level === "out";

  return (
    <p
      className={cn(
        "flex items-center gap-1.5",
        isUnavailable ? "text-muted-foreground" : "text-foreground",
        className,
      )}
    >
      <Icon className="size-4 shrink-0" aria-hidden />
      {stockLabel(product)}
    </p>
  );
};
