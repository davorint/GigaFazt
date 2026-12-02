/**
 * A number as people type it (review 2026-12-01: "396,50" used to become 39,650 in money fields, and "1,000" became 1
 * in others). Spaces, "$" and a leading "+" are ignored; "−" counts as a minus.
 * - Both separators: the last one is the decimal point ("1,234.50" and "1.234,50" are 1234.5).
 * - Only commas: one comma before 1–2 digits is a decimal ("396,50", "0,5"); groups of three are thousands
 *   ("1,234", "12,345,678"); anything else ("12,3456") is not a number.
 * - Only dots: one is the decimal point; several must be groups of three (thousands, "1.234.567").
 * - A trailing separator is still being typed: "396," is 396 for now.
 * NaN when it isn't a number.
 */
export function parseNumber(raw: string): number {
  let s = raw.trim().replace(/[\s$]/g, "").replace(/[−–]/g, "-").replace(/^\+/, "")
  if (!s) return NaN
  // Half typed ("396," on the way to "396,50"): the number so far, so the field doesn't flash an error mid-typing.
  if (/^-?\d+[,.]$/.test(s)) s = s.slice(0, -1)
  const comma = s.lastIndexOf(",")
  const dot = s.lastIndexOf(".")
  if (comma >= 0 && dot >= 0) s = comma > dot ? s.replace(/\./g, "").replace(",", ".") : s.replace(/,/g, "")
  else if (comma >= 0) {
    if ((s.match(/,/g) ?? []).length === 1 && /,\d{1,2}$/.test(s)) s = s.replace(",", ".")
    else if (/^-?\d{1,3}(,\d{3})+$/.test(s)) s = s.replace(/,/g, "")
    else return NaN
  } else if ((s.match(/\./g) ?? []).length > 1) {
    if (!/^-?\d{1,3}(\.\d{3})+$/.test(s)) return NaN
    s = s.replace(/\./g, "")
  }
  return /^-?(\d+\.?\d*|\.\d+)$/.test(s) ? Number(s) : NaN
}
