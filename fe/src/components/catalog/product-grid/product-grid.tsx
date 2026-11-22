import type { TApiProduct } from "@/api/products";
import { ProductCard } from "@/components/catalog/product-card";
import { Skeleton } from "@/components/ui/skeleton";

type TProductGridProps = {
  products: TApiProduct[];
  signedIn: boolean;
  /** productId → quantity in the signed-in customer's cart. */
  inCart: ReadonlyMap<number, number>;
};

const GRID = "grid grid-cols-1 gap-4 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4";

export const ProductGrid = ({ products, signedIn, inCart }: TProductGridProps) => (
  <ul className={GRID}>
    {products.map((product) => (
      <li key={product.id} className="flex">
        <ProductCard product={product} signedIn={signedIn} inCart={inCart.get(product.id) ?? 0} />
      </li>
    ))}
  </ul>
);

/** The loading state: card-shaped placeholders, so the page doesn't jump when the grid arrives. */
export const ProductGridSkeleton = ({ count = 8 }: { count?: number }) => (
  <div className={GRID}>
    {Array.from({ length: count }, (_, index) => (
      <div key={index} className="flex flex-col gap-3 rounded-xl border bg-card p-0">
        <Skeleton className="aspect-square w-full rounded-b-none" />
        <div className="flex flex-col gap-2 p-4">
          <Skeleton className="h-5 w-3/4" />
          <Skeleton className="h-6 w-1/3" />
          <Skeleton className="h-9 w-full" />
        </div>
      </div>
    ))}
  </div>
);
