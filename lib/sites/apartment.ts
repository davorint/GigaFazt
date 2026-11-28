/** How apartments are written in Clientes and the optical tree ("302", "3-02", "3B", "PB", "PH"); shared by the tower view and Instalaciones. */
const norm = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").trim().toLowerCase()

/** The floor and unit an apartment as written points to (null = can't tell). `top` = the tower's floors, for "PH". */
export function parseApartment(raw: string, top: number): { floor: number | null; unit: number | null } | null {
  const s = norm(raw).replace(/^(depto|dpto|departamento|depa|int|interior|no|num|#)\.?\s*/, "")
  if (!s) return null
  const unitOf = (x: string) => (/^\d+$/.test(x) ? Number(x) : /^[a-z]$/.test(x) ? x.charCodeAt(0) - 96 : null)
  // Ground floor and penthouse, with or without a unit.
  let m = s.match(/^(pb|planta baja)[\s\-./]*([a-z]|\d{1,2})?$/)
  if (m) return { floor: 1, unit: m[2] ? unitOf(m[2]) : null }
  m = s.match(/^(ph|penthouse)[\s\-./]*([a-z]|\d{1,2})?$/)
  if (m) return { floor: top, unit: m[2] ? unitOf(m[2]) : null }
  // "3-02", "3 2", "3/2", "3B", "3-B", "12a".
  m = s.match(/^(\d{1,2})\s*[\-./ ]\s*(\d{1,2}|[a-z])$/) ?? s.match(/^(\d{1,2})([a-z])$/)
  if (m) return { floor: Number(m[1]), unit: unitOf(m[2]) }
  // "302", "1203", "0302": the last two digits are the unit.
  m = s.match(/^0*(\d{3,4})$/)
  if (m) {
    const n = Number(m[1])
    return { floor: Math.floor(n / 100), unit: n % 100 || null }
  }
  return null
}
