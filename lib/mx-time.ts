/**
 * The day, month or minute of a saved instant (an ISO timestamp like a report's createdAt) as it was in Mexico City.
 * Slicing the ISO text gives UTC's day instead: anything after 6 pm local showed as the next day, and Números counted
 * the last evening of a month in the next one (review 2026-12-05). A plain YYYY-MM-DD date is returned as it is.
 */
const DAY = /^\d{4}-\d{2}-\d{2}$/
const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Mexico_City", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" })

function local(iso: string): { day: string; time: string } | null {
  if (!iso) return null
  if (DAY.test(iso)) return { day: iso, time: "" }
  const t = Date.parse(iso)
  if (!Number.isFinite(t)) return null
  const p = Object.fromEntries(parts.formatToParts(new Date(t)).map((x) => [x.type, x.value]))
  return { day: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}` }
}

/** YYYY-MM-DD in Mexico City ("" when empty or unreadable). */
export const mxDay = (iso: string) => local(iso)?.day ?? ""
/** YYYY-MM in Mexico City. */
export const mxMonth = (iso: string) => mxDay(iso).slice(0, 7)
/** "YYYY-MM-DD HH:mm" in Mexico City (for exports). */
export const mxStamp = (iso: string) => {
  const l = local(iso)
  return l ? [l.day, l.time].filter(Boolean).join(" ") : ""
}
