import { formatMoney } from "./format-money"

type MoneyProps = {
  /** Amount in integer cents. */
  cents: number
  currency?: string
}

export function Money({ cents, currency = "USD" }: MoneyProps) {
  return <span className="tabular-nums">{formatMoney(cents, currency)}</span>
}
