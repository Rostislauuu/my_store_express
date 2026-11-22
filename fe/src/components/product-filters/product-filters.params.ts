import { addDays, format, isValid, parse } from "date-fns";

import {
  PRODUCT_SORTING_PARAMETERS,
  type TProductQuery,
  type TProductSorting,
  type TProductStatusFilter,
} from "@/api/products";
import { isSameSorting, readSorting, SORTING_KEYS, writeSorting } from "@/shared/sorting";

// Status, created date, sorting and page live in the URL, so a filtered list can be shared and
// reloaded. The Items and Products pages read them the same way; only the default status differs.

export const PRODUCTS_PAGE_SIZE = 20;

const STATUS_FILTERS: TProductStatusFilter[] = ["active", "discontinued", "all"];
const DEFAULT_SORTING: TProductSorting = { sortingParameter: "createdAt", sortingValue: "DESC" };
const LOCAL_DAY = /^\d{4}-\d{2}-\d{2}$/;
const LOCAL_DAY_FORMAT = "yyyy-MM-dd";

export type TProductFilters = TProductSorting & {
  status: TProductStatusFilter;
  /** Local calendar days, YYYY-MM-DD, or "" when unset. Never "to" before "from". */
  from: string;
  to: string;
  page: number;
};

export type TProductFilterKey = keyof TProductFilters;

/**
 * Local midnight of a YYYY-MM-DD day, or null. A real calendar day only: 2026-02-31 is refused
 * rather than rolled into March.
 */
export const parseLocalDay = (value: string | null) => {
  if (!value || !LOCAL_DAY.test(value)) return null;
  const day = parse(value, LOCAL_DAY_FORMAT, new Date());
  return isValid(day) ? day : null;
};

/** A date's local calendar day as YYYY-MM-DD, the form the URL keeps. */
export const formatLocalDay = (date: Date) => format(date, LOCAL_DAY_FORMAT);

const validDay = (value: string | null) => (value && parseLocalDay(value) ? value : "");

/** Unknown or broken values fall back to the defaults, like readUsersFilters. */
export const readProductFilters = (
  params: URLSearchParams,
  { defaultStatus }: { defaultStatus: TProductStatusFilter },
): TProductFilters => {
  const status = params.get("status");
  const from = validDay(params.get("from"));
  const to = validDay(params.get("to"));
  const page = Number(params.get("page"));
  // The picker can't produce an end before the start, but a hand-edited URL can: read it as
  // the range it describes. YYYY-MM-DD strings sort as dates.
  const isReversed = from !== "" && to !== "" && to < from;

  return {
    status: STATUS_FILTERS.includes(status as TProductStatusFilter) ? (status as TProductStatusFilter) : defaultStatus,
    from: isReversed ? to : from,
    to: isReversed ? from : to,
    ...readSorting(params, PRODUCT_SORTING_PARAMETERS, DEFAULT_SORTING),
    page: Number.isInteger(page) && page > 0 ? page : 1,
  };
};

/** Whether anything differs from the page's defaults (apart from the page number). */
export const hasActiveFilters = (filters: TProductFilters, defaultStatus: TProductStatusFilter) =>
  filters.status !== defaultStatus ||
  filters.from !== "" ||
  filters.to !== "" ||
  !isSameSorting(filters, DEFAULT_SORTING);

const isSortingKey = (key: string) => (SORTING_KEYS as readonly string[]).includes(key);

/**
 * The next URL after some filters change, in one step (a date range sets "from" and "to"
 * together; two separate setSearchParams calls in one tick would drop the first). Defaults are
 * left out, so the plain page has a plain URL; the two sorting halves are written together or
 * not at all. Any change other than the page goes back to page 1.
 */
export const writeProductFilters = (
  params: URLSearchParams,
  changes: Partial<TProductFilters>,
  { defaultStatus }: { defaultStatus: TProductStatusFilter },
) => {
  const next = new URLSearchParams(params);
  for (const [key, value] of Object.entries(changes)) {
    if (isSortingKey(key)) continue;
    const text = String(value);
    const isDefault =
      text === "" || (key === "status" && text === defaultStatus) || (key === "page" && text === "1");
    if (isDefault) next.delete(key);
    else next.set(key, text);
  }
  if (changes.sortingParameter || changes.sortingValue) {
    const current = readSorting(params, PRODUCT_SORTING_PARAMETERS, DEFAULT_SORTING);
    writeSorting(
      next,
      {
        sortingParameter: changes.sortingParameter ?? current.sortingParameter,
        sortingValue: changes.sortingValue ?? current.sortingValue,
      },
      DEFAULT_SORTING,
    );
  }
  if (Object.keys(changes).some((key) => key !== "page")) next.delete("page");
  return next;
};

export const clearProductFilters = (params: URLSearchParams) => {
  const next = new URLSearchParams(params);
  for (const key of ["status", "from", "to", ...SORTING_KEYS, "page"]) next.delete(key);
  return next;
};

/**
 * What the API gets: local days become the instants their local midnights fall on, and the
 * end becomes the next day's midnight, exclusive (addDays counts calendar days, so DST days
 * work). The server never needs the timezone.
 */
export const toProductQuery = (filters: TProductFilters, pageSize = PRODUCTS_PAGE_SIZE): TProductQuery => {
  const from = parseLocalDay(filters.from);
  const to = parseLocalDay(filters.to);

  return {
    status: filters.status,
    sortingParameter: filters.sortingParameter,
    sortingValue: filters.sortingValue,
    page: filters.page,
    pageSize,
    createdFrom: from?.toISOString(),
    createdTo: to ? addDays(to, 1).toISOString() : undefined,
  };
};

/** Whether a product created now would show under these filters (for the "hidden by filters" note). */
export const showsNewProducts = (filters: TProductFilters) => {
  const query = toProductQuery(filters);
  const now = Date.now();
  return (
    filters.status !== "discontinued" &&
    (!query.createdFrom || Date.parse(query.createdFrom) <= now) &&
    (!query.createdTo || now < Date.parse(query.createdTo))
  );
};
