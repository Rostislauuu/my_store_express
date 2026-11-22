import { useRef, useState } from "react";
import DatePicker, { type ReactDatePickerCustomHeaderProps } from "react-datepicker";
import { format, isSameDay, startOfDay, type Day } from "date-fns";
import { CalendarIcon, ChevronLeftIcon, ChevronRightIcon, XIcon } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";
import { useMediaQuery } from "@/shared/use-media-query";

import { formatDateRange, formatDay, type TDateRange, type TDateRangePreset } from "./date-range";

// One field for a range of days: a button that reads like an input ("12–19 Nov 2026"), opening
// quick ranges and a react-datepicker calendar. Picking the last day, or a quick range, applies
// it and closes. Escape or a click outside closes without changing anything. The calendar is
// drawn by the .react-datepicker rules in index.css, not the library's own stylesheet.

type TWeekInfoLocale = Intl.Locale & {
  getWeekInfo?: () => { firstDay: number };
  weekInfo?: { firstDay: number };
};

/** The browser locale's first weekday, counted as react-datepicker does (0 is Sunday). Monday if unknown. */
const firstDayOfWeek = (): Day => {
  try {
    const locale = new Intl.Locale(navigator.language) as TWeekInfoLocale;
    // Intl counts 1 (Monday) to 7 (Sunday).
    return ((locale.getWeekInfo?.().firstDay ?? locale.weekInfo?.firstDay ?? 1) % 7) as Day;
  } catch {
    return 1;
  }
};

const WEEK_STARTS_ON = firstDayOfWeek();

// Matches SelectTrigger, so the field sits in a row of selects without standing out.
const TRIGGER_CLASS =
  "flex h-8 w-full min-w-0 items-center gap-2 rounded-lg border border-input bg-transparent pr-2 pl-2.5 text-left text-sm whitespace-nowrap transition-colors outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-destructive aria-invalid:ring-3 aria-invalid:ring-destructive/20 dark:bg-input/30 dark:hover:bg-input/50";

type TCalendarHeaderProps = ReactDatePickerCustomHeaderProps & { monthsShown: number };

/** Month name with the arrows on the outer edges only, so two months read as one strip. */
const CalendarHeader = ({
  monthDate,
  customHeaderCount,
  monthsShown,
  decreaseMonth,
  increaseMonth,
  prevMonthButtonDisabled,
  nextMonthButtonDisabled,
}: TCalendarHeaderProps) => (
  <div className="flex items-center justify-between gap-2 pb-2">
    {customHeaderCount === 0 ? (
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        aria-label="Previous month"
        onClick={decreaseMonth}
        disabled={prevMonthButtonDisabled}
      >
        <ChevronLeftIcon />
      </Button>
    ) : (
      <span className="size-7" />
    )}
    <p className="text-sm font-medium">{format(monthDate, "MMMM yyyy")}</p>
    {customHeaderCount === monthsShown - 1 ? (
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        aria-label="Next month"
        onClick={increaseMonth}
        disabled={nextMonthButtonDisabled}
      >
        <ChevronRightIcon />
      </Button>
    ) : (
      <span className="size-7" />
    )}
  </div>
);

type TRangeCalendarProps = {
  value: TDateRange;
  disableFuture: boolean;
  presets: TDateRangePreset[];
  onApply: (range: TDateRange) => void;
};

/** The popover's body. Mounted on each open, so a half-picked range starts over next time. */
const RangeCalendar = ({ value, disableFuture, presets, onApply }: TRangeCalendarProps) => {
  // react-datepicker can't continue from an end with no start (from a hand-edited URL), so that starts empty.
  const [draft, setDraft] = useState<TDateRange>(value[0] ? value : [null, null]);
  // Read once per opening, so "today" holds still while the calendar is open.
  const [today] = useState(() => startOfDay(new Date()));
  const isWide = useMediaQuery("(min-width: 48rem)");
  const monthsShown = isWide ? 2 : 1;
  const maxDate = disableFuture ? today : undefined;
  const [start, end] = draft;

  const handleChange = ([nextStart, nextEnd]: TDateRange) => {
    if (nextStart && nextEnd) onApply([nextStart, nextEnd]);
    else setDraft([nextStart, nextEnd]);
  };

  const isPresetActive = (preset: TDateRangePreset) => {
    const [presetStart, presetEnd] = preset.range(today);
    return !!start && !!end && isSameDay(start, presetStart) && isSameDay(end, presetEnd);
  };

  const hint = start && !end ? `From ${formatDay(start)}. Now pick the last day.` : "Pick the first day, then the last.";
  const hasAnything = !!(value[0] || value[1] || start);

  return (
    <div className="flex flex-col md:flex-row">
      {presets.length > 0 && (
        <div
          role="group"
          aria-label="Quick ranges"
          className="flex flex-wrap gap-1 border-b p-2 md:w-36 md:flex-col md:flex-nowrap md:border-r md:border-b-0"
        >
          {presets.map((preset) => {
            const isActive = isPresetActive(preset);
            return (
              <Button
                key={preset.label}
                type="button"
                size="sm"
                variant={isActive ? "secondary" : "ghost"}
                aria-pressed={isActive}
                className="md:justify-start"
                onClick={() => onApply(preset.range(today))}
              >
                {preset.label}
              </Button>
            );
          })}
        </div>
      )}

      <div className="flex flex-col">
        <div className="p-3">
          <DatePicker
            inline
            selectsRange
            swapRange
            startDate={start}
            endDate={end}
            onChange={handleChange}
            maxDate={maxDate}
            monthsShown={monthsShown}
            // The month with the range's end (or today) comes last, since later days are usually off limits.
            showPreviousMonths
            openToDate={end ?? start ?? today}
            calendarStartDay={WEEK_STARTS_ON}
            renderCustomHeader={(header) => <CalendarHeader {...header} monthsShown={monthsShown} />}
          />
        </div>
        <div className="flex items-center justify-between gap-3 border-t px-3 py-2">
          <p aria-live="polite" className="text-sm text-muted-foreground">
            {hint}
          </p>
          <Button type="button" variant="ghost" size="sm" disabled={!hasAnything} onClick={() => onApply([null, null])}>
            Clear
          </Button>
        </div>
      </div>
    </div>
  );
};

type TDateRangePickerProps = {
  id: string;
  /** The visible label's id. The button is named by it plus the chosen range. */
  labelId?: string;
  value: TDateRange;
  onChange: (range: TDateRange) => void;
  placeholder?: string;
  /** Days after today can't be picked, e.g. for when something was added. */
  disableFuture?: boolean;
  presets?: TDateRangePreset[];
  className?: string;
};

export const DateRangePicker = ({
  id,
  labelId,
  value,
  onChange,
  placeholder = "Any date",
  disableFuture = false,
  presets = [],
  className,
}: TDateRangePickerProps) => {
  const [isOpen, setIsOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const label = formatDateRange(value);
  const valueId = `${id}-value`;

  const apply = (range: TDateRange) => {
    onChange(range);
    setIsOpen(false);
  };

  const clear = () => {
    onChange([null, null]);
    // The clear button disappears with the value, so keep the keyboard on the field.
    triggerRef.current?.focus();
  };

  return (
    <Popover open={isOpen} onOpenChange={setIsOpen}>
      <div className={cn("relative", className)}>
        <PopoverTrigger asChild>
          <button
            ref={triggerRef}
            id={id}
            type="button"
            aria-labelledby={labelId ? `${labelId} ${valueId}` : undefined}
            className={cn(TRIGGER_CLASS, label && "pr-9")}
          >
            <CalendarIcon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
            <span id={valueId} className={cn("truncate", !label && "text-muted-foreground")}>
              {label ?? placeholder}
            </span>
          </button>
        </PopoverTrigger>
        {label && (
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            aria-label="Clear dates"
            className="absolute top-1/2 right-1.5 -translate-y-1/2 text-muted-foreground"
            onClick={clear}
          >
            <XIcon />
          </Button>
        )}
      </div>
      <PopoverContent
        align="start"
        collisionPadding={16}
        aria-label="Choose dates"
        className="w-auto max-w-[calc(100vw-2rem)] gap-0 p-0"
      >
        <RangeCalendar value={value} disableFuture={disableFuture} presets={presets} onApply={apply} />
      </PopoverContent>
    </Popover>
  );
};
