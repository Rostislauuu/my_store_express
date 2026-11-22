import { useSearchParams } from "react-router";

import type { TProductStatusFilter } from "@/api/products";

import {
  clearProductFilters,
  hasActiveFilters,
  readProductFilters,
  toProductQuery,
  writeProductFilters,
  type TProductFilters,
} from "./product-filters.params";

/** The filters in the URL, the query they make, and the handlers both list pages need. */
export const useProductFilters = (defaultStatus: TProductStatusFilter) => {
  const [searchParams, setSearchParams] = useSearchParams();
  const filters = readProductFilters(searchParams, { defaultStatus });

  const setFilters = (changes: Partial<TProductFilters>) =>
    setSearchParams((previous) => writeProductFilters(previous, changes, { defaultStatus }));

  const hrefFor = (page: number) => `?${writeProductFilters(searchParams, { page }, { defaultStatus })}`;

  return {
    filters,
    query: toProductQuery(filters),
    isFiltered: hasActiveFilters(filters, defaultStatus),
    setFilters,
    clearFilters: () => setSearchParams((previous) => clearProductFilters(previous)),
    hrefFor,
  };
};
