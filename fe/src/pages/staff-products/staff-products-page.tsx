import { toast } from "sonner";

import { useStaffProducts, type TApiCreatedProduct } from "@/api/products";
import { ListPagination } from "@/components/list-pagination";
import { ProductFilters, PRODUCTS_PAGE_SIZE, showsNewProducts, useProductFilters } from "@/components/product-filters";
import { ProductListEmpty } from "@/components/product-list-empty";
import { CreateProductDialog } from "@/components/staff-products/create-product-dialog";
import { ProductsTable } from "@/components/staff-products/products-table";
import { Card, CardContent } from "@/components/ui/card";
import { productCopy, STAFF_STATUS_OPTIONS } from "@/shared/products";
import { QueryState } from "@/shared/query-state";

// /staff/products: the Items page, from the profile dropdown (ITEMS_DFA 1.3). Staff and admin
// only, guarded by requireRoleLoader("staff") in the router. Every status by default.
export const StaffProductsPage = () => {
  const { filters, query, isFiltered, setFilters, clearFilters, hrefFor } = useProductFilters("all");
  const products = useStaffProducts(query);

  const handleCreated = (product: TApiCreatedProduct) => {
    // The lists refetch on their own (useCreateProduct). Say so when these filters would hide it.
    const isHidden = !showsNewProducts(filters);
    toast.success(`${product.name} created`, {
      description: isHidden ? "It's hidden by the current filters." : undefined,
      action: isHidden ? { label: productCopy.clearFilters, onClick: clearFilters } : undefined,
    });
  };

  return (
    <main className="mx-auto flex w-full max-w-5xl flex-col gap-6 px-4 py-8 sm:py-12">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex flex-col gap-1">
          <h1 className="text-2xl font-semibold">{productCopy.itemsTitle}</h1>
          <p className="text-muted-foreground">{productCopy.itemsSubtitle}</p>
        </div>
        <CreateProductDialog onCreated={handleCreated} />
      </div>

      <ProductFilters
        idPrefix="items"
        filters={filters}
        statusOptions={STAFF_STATUS_OPTIONS}
        showClear={isFiltered}
        onChange={setFilters}
        onClear={clearFilters}
      />

      <Card className="py-0">
        <CardContent className="px-0">
          <QueryState
            query={products}
            isEmpty={(data) => data.items.length === 0}
            errorMessage={<span className="block p-2">{productCopy.loadItemsError}</span>}
            emptyMessage={
              <ProductListEmpty
                page={filters.page}
                isFiltered={isFiltered}
                emptyMessage={productCopy.noItems}
                onClearFilters={clearFilters}
                onFirstPage={() => setFilters({ page: 1 })}
              />
            }
          >
            {(data) => <ProductsTable products={data.items} />}
          </QueryState>
        </CardContent>
      </Card>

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
