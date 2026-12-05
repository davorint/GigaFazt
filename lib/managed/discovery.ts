/**
 * "Encontrados sin registrar" (Redes administradas, 2026-12-05): what the edge router saw on the LAN (ARP, DHCP leases,
 * neighbor protocols), minus what's in the inventory and what the team marked "No administrado". Listed: a networking
 * brand's MAC, a device that announced itself (LLDP/CDP/MNDP) or a fixed lease; everything else (phones, laptops) is
 * only counted. The edge router is the site's gateway, so its tables already see every active host (no ping sweep).
 */
import type { SeenLine } from "../wispdavor/routers"
import type { ManagedSite } from "./model"
import { vendorOf } from "./oui"

export type SeenRow = { mac: string; ip: string; iface: string; host: string; identity: string; platform: string; neighbor: boolean; static: boolean; lastSeen: string }
export type Candidate = { mac: string; ip: string; vendor: string | null; identity: string; platform: string; host: string; lastSeen: string; reason: "marca" | "vecino" | "fija" }

const known = (site: ManagedSite) => new Set([...site.devices.map((d) => d.mac).filter(Boolean), ...site.ignoredMacs])

export function candidates(seen: SeenRow[], site: ManagedSite): Candidate[] {
  const skip = known(site)
  const out: Candidate[] = []
  for (const s of seen) {
    if (skip.has(s.mac)) continue
    const vendor = vendorOf(s.mac)
    const reason = vendor ? "marca" : s.neighbor ? "vecino" : s.static ? "fija" : null
    if (reason) out.push({ mac: s.mac, ip: s.ip, vendor, identity: s.identity, platform: s.platform, host: s.host, lastSeen: s.lastSeen, reason })
  }
  return out
}

/** Hosts seen that aren't listed (phones, laptops…). */
export const othersCount = (seen: SeenRow[], site: ManagedSite) => {
  const skip = known(site)
  return seen.filter((s) => !skip.has(s.mac) && !vendorOf(s.mac) && !s.neighbor && !s.static).length
}

export type MergedSeen = Omit<SeenRow, "lastSeen">

/** One row per MAC from a report's lines: the first address and interface given, the lease's name and fixed flag, the neighbor's identity. */
export function mergeSeen(lines: SeenLine[]): MergedSeen[] {
  const by = new Map<string, MergedSeen>()
  for (const l of lines) {
    const m = by.get(l.mac) ?? { mac: l.mac, ip: "", iface: "", host: "", identity: "", platform: "", neighbor: false, static: false }
    m.ip ||= l.ip
    m.iface ||= l.iface
    m.host ||= l.host
    m.identity ||= l.identity
    m.platform ||= l.platform
    m.neighbor ||= l.source === "n"
    m.static ||= l.static
    by.set(l.mac, m)
  }
  return [...by.values()]
}
