/** Pruebas en equipo: the rules that judge the server's evidence and what may be saved (pure; server.ts uses them). */
export type Verdict = "pasa" | "falla" | "omitida"
export const VERDICTS: Verdict[] = ["pasa", "falla", "omitida"]
export const isVerdict = (v: unknown): v is Verdict => typeof v === "string" && (VERDICTS as string[]).includes(v)

export const MAX_OUTPUT = 20000
export const MAX_NOTE = 500
export const clampOutput = (s: string) => s.slice(0, MAX_OUTPUT)

/** Something happened within the last `minutes` (an ISO time; empty = never). */
export const recent = (iso: string, minutes: number, now = Date.now()) => !!iso && now - Date.parse(iso) < minutes * 60000

/** The create + disable actions of a round trip: true both done, false one failed, null still on its way. */
export function roundTrip(statuses: string[]): boolean | null {
  if (statuses.some((s) => s === "error" || s === "failed")) return false
  if (statuses.length >= 2 && statuses.every((s) => s === "done")) return true
  return null
}
