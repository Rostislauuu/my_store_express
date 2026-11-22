import type { TApiProduct, TProductSorting, TProductStatus, TProductStatusFilter } from "@/api/products";

// Product wording in one file, shared by the Products page and the Items table (ITEMS_DFA 1.4).
// Every state is text: status is never colour alone.

/** At or below this many left, a card says "Only N left" instead of "In stock". */
export const LOW_STOCK_THRESHOLD = 5;

export const PRODUCT_STATUS_LABEL: Record<TProductStatus, string> = {
  active: "Active",
  discontinued: "Discontinued",
};

export type TStatusOption = { value: TProductStatusFilter; label: string };

/** The Items page speaks about lifecycle. */
export const STAFF_STATUS_OPTIONS: TStatusOption[] = [
  { value: "all", label: "All statuses" },
  { value: "active", label: "Active" },
  { value: "discontinued", label: "Discontinued" },
];

/** The Products page speaks about buying. */
export const CUSTOMER_STATUS_OPTIONS: TStatusOption[] = [
  { value: "active", label: "On sale" },
  { value: "discontinued", label: "No longer sold" },
  { value: "all", label: "All products" },
];

/** The Sort select: one option per sortingParameter and sortingValue pair, newest first by default. */
export const PRODUCT_SORT_OPTIONS: { label: string; sorting: TProductSorting }[] = [
  { label: "Newest first", sorting: { sortingParameter: "createdAt", sortingValue: "DESC" } },
  { label: "Oldest first", sorting: { sortingParameter: "createdAt", sortingValue: "ASC" } },
  { label: "Price: low to high", sorting: { sortingParameter: "price", sortingValue: "ASC" } },
  { label: "Price: high to low", sorting: { sortingParameter: "price", sortingValue: "DESC" } },
];

export type TStockLevel = "discontinued" | "out" | "low" | "in";

/** Checked in order: discontinued, none left, a few left, plenty. */
export const stockLevel = ({ status, available }: Pick<TApiProduct, "status" | "available">): TStockLevel => {
  if (status === "discontinued") return "discontinued";
  if (available <= 0) return "out";
  if (available <= LOW_STOCK_THRESHOLD) return "low";
  return "in";
};

export const stockLabel = (product: Pick<TApiProduct, "status" | "available">) => {
  switch (stockLevel(product)) {
    case "discontinued":
      return "No longer sold";
    case "out":
      return "Out of stock";
    case "low":
      return `Only ${product.available} left`;
    default:
      return "In stock";
  }
};

/** The Items table's stock cell: "12 in stock, 2 held". */
export const staffStockLabel = ({ onHand, reserved }: { onHand: number; reserved: number }) =>
  reserved > 0 ? `${onHand} in stock, ${reserved} held` : `${onHand} in stock`;

export const productCopy = {
  productsTitle: "Products",
  productsSubtitle: "Everything in the store. Add what you like to your cart.",
  itemsTitle: "Items",
  itemsSubtitle: "Everything the store sells, with its stock.",
  createItem: "Create item",
  noProducts: "No products yet.",
  noItems: "No items yet. Create the first one.",
  noMatches: "Nothing matches these filters.",
  clearFilters: "Clear filters",
  dateAdded: "Date added",
  anyDate: "Any date",
  pastLastPage: "This page is empty.",
  firstPage: "Go to the first page",
  loadProductsError: "We couldn't load the products.",
  loadItemsError: "We couldn't load the items.",
  noPicture: "No picture",
  // The product page (FE-5).
  backToProducts: "Back to products",
  description: "Description",
  addedOn: "Added",
  productNotFound: "Product not found",
  productNotFoundHint: "It may have been removed, or the link is wrong.",
  browseProducts: "Browse products",
  loadProductError: "We couldn't load this product.",
  inCart: (quantity: number) => `${quantity} in your cart`,
};
