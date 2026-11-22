// The one sorting shape every list uses, in the API query and in the page URL: sortingParameter
// names what to sort by (from that list's allowlist), sortingValue is the direction, in capitals.

export const SORTING_VALUES = ["ASC", "DESC"] as const;
export type TSortingValue = (typeof SORTING_VALUES)[number];

export type TSorting<TParameter extends string> = {
  sortingParameter: TParameter;
  sortingValue: TSortingValue;
};
