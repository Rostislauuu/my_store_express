type MoneyProps = {
  /** Amount in integer cents. */
  cents: number
  currency?: string
}

export function Money({ cents, currency = "USD" }: MoneyProps) {
  const formatted = new Intl.NumberFormat("en-US", {
    style: "currency",
    currency,
  }).format(cents / 100)

  return <span className="tabular-nums">{formatted}</span>
}
