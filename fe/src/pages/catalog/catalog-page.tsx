import { useMemo } from "react";

import { useMe } from "@/api/auth";
import { useCart } from "@/api/cart";
import { useProducts } from "@/api/products";
import { ProductGrid, ProductGridSkeleton } from "@/components/catalog/product-grid";
import { ListPagination } from "@/components/list-pagination";
import { ProductFilters, PRODUCTS_PAGE_SIZE, useProductFilters } from "@/components/product-filters";
import { ProductListEmpty } from "@/components/product-list-empty";
import { CUSTOMER_STATUS_OPTIONS, productCopy } from "@/shared/products";
import { QueryState } from "@/shared/query-state";

// "/": the Products page, reached from the header logo (ITEMS_DFA 1.3). Public. On-sale
// products by default, with the same filters as the Items page, and add to cart on each card.
export const CatalogPage = () => {
  const { filters, query, isFiltered, setFilters, clearFilters, hrefFor } = useProductFilters("active");
  const products = useProducts(query);
  const { data: user = null } = useMe();
  // Shared with the header's cart link, so this costs no extra request.
  const cart = useCart({ enabled: user !== null });

  const inCart = useMemo(
    () => new Map((cart.data?.items ?? []).map((line) => [line.productId, line.quantity])),
    [cart.data],
  );

  return (
    <main className="mx-auto flex w-full max-w-5xl flex-col gap-6 px-4 py-8 sm:py-12">
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold">{productCopy.productsTitle}</h1>
        <p className="text-muted-foreground">{productCopy.productsSubtitle}</p>
      </div>

      <ProductFilters
        idPrefix="products"
        filters={filters}
        statusOptions={CUSTOMER_STATUS_OPTIONS}
        showClear={isFiltered}
        onChange={setFilters}
        onClear={clearFilters}
      />

      <QueryState
        query={products}
        isEmpty={(data) => data.items.length === 0}
        loading={<ProductGridSkeleton />}
        errorMessage={productCopy.loadProductsError}
        emptyMessage={
          <ProductListEmpty
            page={filters.page}
            isFiltered={isFiltered}
            emptyMessage={productCopy.noProducts}
            onClearFilters={clearFilters}
            onFirstPage={() => setFilters({ page: 1 })}
          />
        }
      >
        {(data) => <ProductGrid products={data.items} signedIn={user !== null} inCart={inCart} />}
      </QueryState>

      {products.data && products.data.total > 0 && (
        <ListPagination
          page={filters.page}
          pageSize={PRODUCTS_PAGE_SIZE}
          total={products.data.total}
          hrefFor={hrefFor}
          onPageChange={(page) => setFilters({ page })}
        />
      )}
    </main>
  );
};
