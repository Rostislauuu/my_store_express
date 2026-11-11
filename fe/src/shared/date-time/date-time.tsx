const dateTimeFormat = new Intl.DateTimeFormat(undefined, {
  dateStyle: "medium",
  timeStyle: "short",
});
const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: "medium" });

type TDateTimeProps = {
  /** UTC ISO string from the API; shown in the browser's timezone. */
  value: string;
  dateOnly?: boolean;
};

export const DateTime = ({ value, dateOnly = false }: TDateTimeProps) => (
  <time dateTime={value}>
    {(dateOnly ? dateFormat : dateTimeFormat).format(new Date(value))}
  </time>
);
