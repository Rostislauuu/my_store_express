import type { TProductStatusFilter } from "@/api/products";
import { DateRangePicker, PAST_DATE_RANGE_PRESETS } from "@/components/date-range-picker";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { PRODUCT_SORT_OPTIONS, productCopy, type TStatusOption } from "@/shared/products";
import { sortingKey } from "@/shared/sorting";

import { formatLocalDay, parseLocalDay, type TProductFilters } from "./product-filters.params";

type TProductFiltersProps = {
  /** Prefix for the inputs' ids, so two lists on one page wouldn't clash. */
  idPrefix: string;
  filters: TProductFilters;
  statusOptions: TStatusOption[];
  showClear: boolean;
  onChange: (changes: Partial<TProductFilters>) => void;
  onClear: () => void;
};

// Status, the date added as one range field (quick ranges and a calendar), and sort.
// The same component on the Items and Products pages; only the status wording differs.
export const ProductFilters = ({ idPrefix, filters, statusOptions, showClear, onChange, onClear }: TProductFiltersProps) => {
  const id = (name: string) => `${idPrefix}-${name}`;

  return (
    // One row from md: the three fields and "Clear filters", bottom-aligned so the button lines up
    // with the fields under their labels. The date column is a little wider, since a range like
    // "28 Oct – 3 Nov 2026" is the longest value. Stacked on phones.
    <div className="grid grid-cols-1 items-end gap-3 md:grid-cols-[minmax(0,1fr)_minmax(0,1.25fr)_minmax(0,1fr)_auto]">
      <div className="flex flex-col gap-2">
        <Label htmlFor={id("status")}>Status</Label>
        <Select value={filters.status} onValueChange={(value) => onChange({ status: value as TProductStatusFilter })}>
          <SelectTrigger id={id("status")} className="w-full">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {statusOptions.map(({ value, label }) => (
              <SelectItem key={value} value={value}>
                {label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <div className="flex flex-col gap-2">
        <Label id={id("added-label")} htmlFor={id("added")}>
          {productCopy.dateAdded}
        </Label>
        <DateRangePicker
          id={id("added")}
          labelId={id("added-label")}
          value={[parseLocalDay(filters.from), parseLocalDay(filters.to)]}
          onChange={([start, end]) =>
            onChange({ from: start ? formatLocalDay(start) : "", to: end ? formatLocalDay(end) : "" })
          }
          placeholder={productCopy.anyDate}
          // Nothing is added in the future.
          disableFuture
          presets={PAST_DATE_RANGE_PRESETS}
        />
      </div>

      <div className="flex flex-col gap-2">
        <Label htmlFor={id("sort")}>Sort</Label>
        {/* One option per sortingParameter and sortingValue pair; its value is "price:ASC" and so on. */}
        <Select
          value={sortingKey(filters)}
          onValueChange={(value) => {
            const option = PRODUCT_SORT_OPTIONS.find(({ sorting }) => sortingKey(sorting) === value);
            if (option) onChange(option.sorting);
          }}
        >
          <SelectTrigger id={id("sort")} className="w-full">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {PRODUCT_SORT_OPTIONS.map(({ label, sorting }) => (
              <SelectItem key={sortingKey(sorting)} value={sortingKey(sorting)}>
                {label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <Button type="button" variant="ghost" onClick={onClear} disabled={!showClear}>
        {productCopy.clearFilters}
      </Button>
    </div>
  );
};
