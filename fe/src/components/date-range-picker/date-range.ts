import { startOfMonth, startOfYear, subDays } from "date-fns";

export type TDateRange = [start: Date | null, end: Date | null];

/** A one-click range, worked out from today's local midnight when the calendar opens. */
export type TDateRangePreset = {
  label: string;
  range: (today: Date) => [start: Date, end: Date];
};

/** Ranges that end today, for dates in the past such as when something was added. */
export const PAST_DATE_RANGE_PRESETS: TDateRangePreset[] = [
  { label: "Today", range: (today) => [today, today] },
  { label: "Last 7 days", range: (today) => [subDays(today, 6), today] },
  { label: "Last 30 days", range: (today) => [subDays(today, 29), today] },
  { label: "This month", range: (today) => [startOfMonth(today), today] },
  {
    label: "Last month",
    range: (today) => {
      const lastDay = subDays(startOfMonth(today), 1);
      return [startOfMonth(lastDay), lastDay];
    },
  },
  { label: "This year", range: (today) => [startOfYear(today), today] },
];

// The browser's own date style, like DateTime: "19 Nov 2026" in en-GB, "Nov 19, 2026" in en-US.
const dayFormat = new Intl.DateTimeFormat(undefined, { dateStyle: "medium" });

export const formatDay = (date: Date) => dayFormat.format(date);

/** "12–19 Nov 2026", "28 Oct – 3 Nov 2026", "From 12 Nov 2026", "Until 19 Nov 2026", or null. */
export const formatDateRange = ([start, end]: TDateRange) => {
  if (start && end) return dayFormat.formatRange(start, end);
  if (start) return `From ${formatDay(start)}`;
  if (end) return `Until ${formatDay(end)}`;
  return null;
};
