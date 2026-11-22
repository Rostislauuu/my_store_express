/** What a price input accepts: whole dollars, optionally with one or two cents digits. */
export const PRICE_PATTERN = /^\d{1,6}(\.\d{1,2})?$/

/**
 * "60.5" → 6050. Splits on the dot instead of multiplying a float, so "0.29" is 29,
 * not 28.999999999999996. Returns null for anything PRICE_PATTERN refuses.
 */
export function parsePriceToCents(text: string): number | null {
  const value = text.trim()
  if (!PRICE_PATTERN.test(value)) return null
  const [dollars, cents = ""] = value.split(".")
  return Number(dollars) * 100 + Number(cents.padEnd(2, "0"))
}
