import { SORTING_VALUES, type TSorting, type TSortingValue } from "@/api/sorting";

// Sorting in a page's URL, under the same names the API takes: ?sortingParameter=price&sortingValue=ASC.

export const SORTING_KEYS = ["sortingParameter", "sortingValue"] as const;

export const isSameSorting = <P extends string>(a: TSorting<P>, b: TSorting<P>) =>
  a.sortingParameter === b.sortingParameter && a.sortingValue === b.sortingValue;

/** The sorting in a URL. An unknown or missing half falls back on its own, as the API does. */
export const readSorting = <P extends string>(
  params: URLSearchParams,
  parameters: readonly P[],
  fallback: TSorting<P>,
): TSorting<P> => {
  const parameter = params.get("sortingParameter");
  const value = params.get("sortingValue");
  return {
    sortingParameter: parameters.includes(parameter as P) ? (parameter as P) : fallback.sortingParameter,
    sortingValue: SORTING_VALUES.includes(value as TSortingValue) ? (value as TSortingValue) : fallback.sortingValue,
  };
};

/**
 * Writes both halves, or neither when they're the list's default, so the plain list has a
 * plain URL. Changes `params` in place.
 */
export const writeSorting = <P extends string>(params: URLSearchParams, sorting: TSorting<P>, fallback: TSorting<P>) => {
  if (isSameSorting(sorting, fallback)) {
    for (const key of SORTING_KEYS) params.delete(key);
    return;
  }
  params.set("sortingParameter", sorting.sortingParameter);
  params.set("sortingValue", sorting.sortingValue);
};

/** A Select's string value for a sorting, such as "price:ASC". */
export const sortingKey = <P extends string>({ sortingParameter, sortingValue }: TSorting<P>) =>
  `${sortingParameter}:${sortingValue}`;
