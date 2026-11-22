const moneyFormats = new Map<string, Intl.NumberFormat>()

/** Integer cents as currency text, for places that need a string (messages, labels). */
export function formatMoney(cents: number, currency = "USD") {
  let format = moneyFormats.get(currency)
  if (!format) {
    format = new Intl.NumberFormat("en-US", { style: "currency", currency })
    moneyFormats.set(currency, format)
  }
  return format.format(cents / 100)
}
