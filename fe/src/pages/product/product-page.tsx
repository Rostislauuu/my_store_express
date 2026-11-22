import { ChevronLeftIcon, PackageXIcon } from "lucide-react";
import { Link, useLocation, useParams } from "react-router";

import { useMe } from "@/api/auth";
import { useCart } from "@/api/cart";
import { isNotFoundError, useAvailability, useProduct } from "@/api/products";
import { ProductDetails, ProductDetailsSkeleton } from "@/components/product/product-details";
import { Button } from "@/components/ui/button";
import { AuthLayout } from "@/layouts/auth-layout";
import { safeRedirect } from "@/shared/auth/safe-redirect";
import { productCopy } from "@/shared/products";
import { QueryState } from "@/shared/query-state";

// Digits only, no leading zero; anything else is "not found" without asking the API.
const PRODUCT_ID = /^[1-9]\d{0,15}$/;

// /products/:productId, public (FE-5, guide 7.3). The description and pictures come from
// GET /products/:id (cached about a minute, like the list); status, price and stock from
// /availability, which is never served from the cache.
export const ProductPage = () => {
  const { productId = "" } = useParams();
  const location = useLocation();
  const id = PRODUCT_ID.test(productId) ? Number(productId) : null;
  const product = useProduct(id);
  const availability = useAvailability(id);
  const { data: user = null } = useMe();
  // Shared with the header's cart link, so this costs no extra request.
  const cart = useCart({ enabled: user !== null });

  // A product card passes the list's URL, filters and page included, so "back" returns there.
  const backState = location.state as { backTo?: unknown } | null;
  const backTo = safeRedirect(typeof backState?.backTo === "string" ? backState.backTo : null);

  if (id === null || isNotFoundError(product.error)) {
    return (
      <AuthLayout icon={PackageXIcon} title={productCopy.productNotFound} description={productCopy.productNotFoundHint}>
        <Button asChild>
          <Link to={backTo}>{productCopy.browseProducts}</Link>
        </Button>
      </AuthLayout>
    );
  }

  const inCart = cart.data?.items.find((line) => line.productId === id)?.quantity ?? 0;

  return (
    <main className="mx-auto flex w-full max-w-5xl flex-col gap-6 px-4 py-8 sm:py-12">
      <Link
        to={backTo}
        className="inline-flex items-center gap-1 self-start text-sm text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
      >
        <ChevronLeftIcon className="size-4" aria-hidden />
        {productCopy.backToProducts}
      </Link>

      <QueryState query={product} loading={<ProductDetailsSkeleton />} errorMessage={productCopy.loadProductError}>
        {(data) => {
          const live = availability.data;
          // Until /availability answers, or if it fails, the values that came with the details.
          const current = live
            ? { ...data, status: live.status, priceCents: live.priceCents, available: live.available }
            : data;
          return <ProductDetails product={current} signedIn={user !== null} inCart={inCart} />;
        }}
      </QueryState>
    </main>
  );
};
