/** Searching managed networks (list of Redes administradas): every word must match. */
import { normalizeMac, type ManagedSite } from "./model"

const fold = (s: string) =>
  s
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()

/** The site's name, address, owner, or a device's serial, model, place, IP or MAC (any spelling); accents ignored. */
export function matchesSite(s: ManagedSite, owner: string, q: string): boolean {
  const words = fold(q).split(/\s+/).filter(Boolean)
  if (!words.length) return true
  const hay = fold([s.name, s.address, s.municipality, owner, ...s.devices.flatMap((d) => [d.serial, d.mac, d.mac.replace(/:/g, ""), d.ip, d.model, d.location])].join(" "))
  return words.every((w) => hay.includes(w) || (normalizeMac(w) !== "" && hay.includes(normalizeMac(w).toLowerCase())))
}
