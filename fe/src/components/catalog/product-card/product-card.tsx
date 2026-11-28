import { ShoppingCartIcon } from "lucide-react";
import { Link, useLocation } from "react-router";

import type { TApiProduct } from "@/api/products";
import { AddToCartButton } from "@/components/add-to-cart-button";
import { ProductImage } from "@/components/product-image";
import { StockStatus } from "@/components/stock-status";
import { TopBadge } from "@/components/top-badge";
import { Card } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import { Money } from "@/shared/money";
import { productCopy, stockLevel } from "@/shared/products";

type TProductCardProps = {
  product: TApiProduct;
  signedIn: boolean;
  /** How many the signed-in customer already has in the cart. */
  inCart: number;
};

// One product on the Products page (ITEMS_DFA 1.3, 1.4): picture, name, price, a stock line
// in words with an icon (never colour alone), and add to cart. The picture and the name open
// the product page, which links back to this same filtered list.
export const ProductCard = ({ product, signedIn, inCart }: TProductCardProps) => {
  const { pathname, search } = useLocation();
  const isDiscontinued = stockLevel(product) === "discontinued";
  const to = `/products/${product.id}`;
  const state = { backTo: `${pathname}${search}` };

  return (
    <Card className={cn("w-full gap-0 overflow-hidden py-0", isDiscontinued && "bg-muted")}>
      <div className="relative">
        {/* The name is the one link in the tab order; the picture is the same link for the mouse. */}
        <Link to={to} state={state} tabIndex={-1} aria-hidden>
          <ProductImage
            src={product.image?.thumbUrl ?? null}
            alt=""
            className={cn("w-full rounded-none", isDiscontinued && "opacity-60")}
          />
        </Link>
        {product.isTop && <TopBadge className="pointer-events-none absolute top-2 left-2 shadow-sm" />}
      </div>
      <div className="flex flex-1 flex-col gap-3 p-4">
        <div className="flex flex-col gap-1">
          <h2 className="leading-snug font-medium">
            <Link to={to} state={state} className="underline-offset-4 hover:underline">
              {product.name}
            </Link>
          </h2>
          <p className="text-lg font-semibold">
            <Money cents={product.priceCents} />
          </p>
        </div>
        <div className="flex flex-col gap-1 text-sm">
          <StockStatus product={product} />
          {inCart > 0 && (
            <p className="flex items-center gap-1.5 text-muted-foreground">
              <ShoppingCartIcon className="size-4 shrink-0" aria-hidden />
              {productCopy.inCart(inCart)}
            </p>
          )}
        </div>
        <div className="mt-auto">
          <AddToCartButton product={product} signedIn={signedIn} />
        </div>
      </div>
    </Card>
  );
};
