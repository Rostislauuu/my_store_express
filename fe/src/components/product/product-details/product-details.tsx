import { ShoppingCartIcon } from "lucide-react";

import type { TApiProductDetail } from "@/api/products";
import { ProductGallery } from "@/components/product/product-gallery";
import { ProductPurchase } from "@/components/product/product-purchase";
import { StockStatus } from "@/components/stock-status";
import { TopBadge } from "@/components/top-badge";
import { Skeleton } from "@/components/ui/skeleton";
import { DateTime } from "@/shared/date-time";
import { Money } from "@/shared/money";
import { productCopy, stockLevel } from "@/shared/products";

type TProductDetailsProps = {
  /** Status, price and available are the live ones when the availability query has answered. */
  product: TApiProductDetail;
  signedIn: boolean;
  inCart: number;
};

// The product page's body (FE-5): pictures on one side; name, price, stock, add to cart and the
// description on the other. One column on phones, pictures first.
export const ProductDetails = ({ product, signedIn, inCart }: TProductDetailsProps) => (
  <article className="grid items-start gap-8 md:grid-cols-2">
    <ProductGallery
      key={product.id}
      images={product.images}
      name={product.name}
      isMuted={stockLevel(product) === "discontinued"}
    />

    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-2">
        {product.isTop && <TopBadge />}
        <h1 className="text-2xl font-semibold sm:text-3xl">{product.name}</h1>
        <p className="text-2xl font-semibold">
          <Money cents={product.priceCents} />
        </p>
      </div>

      <div className="flex flex-col gap-1">
        <StockStatus product={product} />
        {inCart > 0 && (
          <p className="flex items-center gap-1.5 text-sm text-muted-foreground">
            <ShoppingCartIcon className="size-4 shrink-0" aria-hidden />
            {productCopy.inCart(inCart)}
          </p>
        )}
      </div>

      <ProductPurchase key={product.id} product={product} signedIn={signedIn} inCart={inCart} />

      {product.description && (
        <section className="flex flex-col gap-2 border-t pt-6">
          <h2 className="font-medium">{productCopy.description}</h2>
          {/* Plain text from the API; line breaks are kept, nothing is parsed as markup. */}
          <p className="whitespace-pre-line text-muted-foreground">{product.description}</p>
        </section>
      )}

      <p className="text-sm text-muted-foreground">
        {productCopy.addedOn} <DateTime value={product.createdAt} dateOnly />
      </p>
    </div>
  </article>
);

/** The loading state, shaped like the page so nothing jumps when it arrives. */
export const ProductDetailsSkeleton = () => (
  <div className="grid items-start gap-8 md:grid-cols-2">
    <Skeleton className="aspect-square w-full rounded-xl" />
    <div className="flex flex-col gap-4">
      <Skeleton className="h-9 w-3/4" />
      <Skeleton className="h-8 w-1/3" />
      <Skeleton className="h-5 w-1/4" />
      <Skeleton className="h-9 w-full" />
      <Skeleton className="h-20 w-full" />
    </div>
  </div>
);
