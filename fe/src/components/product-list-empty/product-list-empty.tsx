import type { ReactNode } from "react";

import { Button } from "@/components/ui/button";
import { productCopy } from "@/shared/products";

type TProductListEmptyProps = {
  page: number;
  isFiltered: boolean;
  /** What to say when there's nothing at all, with an optional action (Create item). */
  emptyMessage: string;
  emptyAction?: ReactNode;
  onClearFilters: () => void;
  onFirstPage: () => void;
};

// The three empty cases of a product list: a page past the end, filters that match nothing,
// and no products at all. Each says why, and offers the way out.
export const ProductListEmpty = ({
  page,
  isFiltered,
  emptyMessage,
  emptyAction,
  onClearFilters,
  onFirstPage,
}: TProductListEmptyProps) => {
  const [message, action] =
    page > 1
      ? [productCopy.pastLastPage, <Button key="first" type="button" variant="outline" size="sm" onClick={onFirstPage}>{productCopy.firstPage}</Button>]
      : isFiltered
        ? [productCopy.noMatches, <Button key="clear" type="button" variant="outline" size="sm" onClick={onClearFilters}>{productCopy.clearFilters}</Button>]
        : [emptyMessage, emptyAction];

  return (
    <span className="flex flex-col items-center gap-3 p-8 text-center">
      <span>{message}</span>
      {action}
    </span>
  );
};
