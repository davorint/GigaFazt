/**
 * A light reading of an installation and its verdict (owner, 2026-11-28). "bien": inside the limits and not more than
 * `tolerance` dB below what the deployment's tree expects at that point; else "revisar" (a dirty connector, a tight
 * bend, a bad splice: caught before the installer leaves). Not measured = "omitido", with its reason.
 *
 * Default limits are Clientes' "bien" band for the ONT (lib/clients/optics: sensitivity −27 + margin 3 = −24, overload
 * −8) and 1.5 dB; admins change them (wisp_settings "instalaciones").
 */
import { MARGIN, ONT_OVERLOAD, ONT_SENSITIVITY } from "../clients/optics"
import type { PointAt } from "../optical/tree"

export type Limits = { min: number; max: number; tolerance: number }
export const DEFAULT_LIMITS: Limits = { min: ONT_SENSITIVITY + MARGIN, max: ONT_OVERLOAD, tolerance: 1.5 }
export const WAVELENGTHS = [1490, 1310, 1550, 1577] as const
export type Wavelength = (typeof WAVELENGTHS)[number]
export const READING_STATUSES = ["bien", "revisar", "omitido"] as const
export type ReadingStatus = (typeof READING_STATUSES)[number]

export function readingStatus(dbm: number | null, expected: number | null, l: Limits): ReadingStatus {
  if (dbm === null) return "omitido"
  if (dbm < l.min || dbm > l.max) return "revisar"
  if (expected !== null && dbm < expected - l.tolerance - 1e-9) return "revisar"
  return "bien"
}

export function decodeLimits(v: unknown): Limits {
  const o = v && typeof v === "object" ? (v as Record<string, unknown>) : {}
  const n = (x: unknown, lo: number, hi: number, d: number) => (typeof x === "number" && Number.isFinite(x) && x >= lo && x <= hi ? x : d)
  const min = n(o.min, -40, 0, DEFAULT_LIMITS.min)
  const max = n(o.max, -30, 10, DEFAULT_LIMITS.max)
  return min < max ? { min, max, tolerance: n(o.tolerance, 0, 10, DEFAULT_LIMITS.tolerance) } : DEFAULT_LIMITS
}

/** A reading as the server keeps it and answers it. */
export type Reading = {
  id: string
  installationId: string
  siteId: string
  nodeId: string
  output: number
  at: PointAt
  dbm: number | null
  wavelength: number
  expected: number | null
  status: ReadingStatus
  reason: string
  replacesId: string
  photoId: string
  measuredAt: string
  receivedAt: string
  lat: number | null
  lng: number | null
  member: string
}

/** Each point's reading in force: the newest one nothing replaces (corrections stay in the list, struck through). */
export function current(readings: Reading[]): Map<string, Reading> {
  const replaced = new Set(readings.map((r) => r.replacesId).filter(Boolean))
  const out = new Map<string, Reading>()
  for (const r of [...readings].sort((a, b) => a.receivedAt.localeCompare(b.receivedAt))) {
    if (replaced.has(r.id)) continue
    out.set(`${r.nodeId}:${r.output}:${r.at}`, r)
  }
  return out
}

/** dBm as typed: "-21.4", "−21,4", "21.4" (a meter shows the sign; a missing one is a negative reading) → number. */
export function parseDbm(raw: string): number | null {
  const s = raw.trim().replace(/[−–]/g, "-").replace(",", ".").replace(/\s*dbm$/i, "")
  if (!/^[-+]?\d{1,2}(\.\d{1,2})?$/.test(s)) return null
  const v = Number(s)
  const signed = /^[-+]/.test(s) ? v : -v
  return signed >= -50 && signed <= 10 ? Math.round(signed * 100) / 100 : null
}
