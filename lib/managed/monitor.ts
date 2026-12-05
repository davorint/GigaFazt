/**
 * Watching a managed network (owner, 2026-12-05: "monitor it"): each report of the edge router carries a ping of every
 * device in its list wd-monitor. Pure rules here; storage and alerts in monitor-server.ts.
 *
 * - A device is down after 2 reports in a row without a reply, and up again on the first reply. Nothing is said on the
 *   first sight of a device, nor while it stays as it was.
 * - The router's list follows the inventory: a ping for an address no device has → removed; a device not pinged
 *   (not on the router's list yet) → added, and not counted as a miss meanwhile.
 * - A carrier's gateway silent (or gone from the routing table) on 2 reports → lost; first reply → back.
 */
import type { ManagedPing } from "../wispdavor/routers"
import type { GatewayPing } from "../wispdavor/monitor"
import type { Device, DeviceKind, ManagedCarrier } from "./model"

export const DOWN_AFTER = 2
/** A carrier gateway absent this many reports in a row (its IP changed: DHCP) is forgotten, without an alert. */
export const FORGET_AFTER = 12

export type DeviceState = { deviceId: string; ip: string; up: boolean; misses: number; rtt: number | null; loss: number | null; changedAt: string }
export type Target = { deviceId: string; ip: string }

const lossOf = (p: { sent: number; received: number }) => (p.sent ? Math.round((1 - p.received / p.sent) * 1000) / 1000 : 1)

export function step(prev: Map<string, DeviceState>, targets: Target[], pings: ManagedPing[], now: string): { states: DeviceState[]; wentDown: string[]; cameUp: string[]; add: Target[]; remove: string[] } {
  const byIp = new Map(pings.map((p) => [p.ip, p]))
  const wanted = new Set(targets.map((t) => t.ip))
  const states: DeviceState[] = []
  const wentDown: string[] = []
  const cameUp: string[] = []
  const add: Target[] = []
  for (const t of targets) {
    const before = prev.get(t.deviceId)
    const p = byIp.get(t.ip)
    if (!p) {
      add.push(t)
      if (before) states.push({ ...before, ip: t.ip })
      continue
    }
    const answered = p.received > 0
    const misses = answered ? 0 : (before?.misses ?? 0) + 1
    const up = answered ? true : misses >= DOWN_AFTER ? false : (before?.up ?? true)
    if (before && before.up && !up) wentDown.push(t.deviceId)
    if (before && !before.up && up) cameUp.push(t.deviceId)
    const changed = !before || before.up !== up
    states.push({ deviceId: t.deviceId, ip: t.ip, up, misses, rtt: answered ? p.rtt : null, loss: lossOf(p), changedAt: changed ? now : before.changedAt })
  }
  const remove = [...new Set(pings.filter((p) => !wanted.has(p.ip)).map((p) => p.ip))]
  return { states, wentDown, cameUp, add, remove }
}

export type GatewayState = { ip: string; up: boolean; misses: number }

/** The carriers' gateways: one absent from the report counts as a miss too (its route went away with the link). */
export function gatewayStep(prev: Map<string, GatewayState>, gateways: GatewayPing[]): { states: GatewayState[]; lost: string[]; back: string[]; forget: string[] } {
  const seen = new Map(gateways.map((g) => [g.ip, g]))
  const ips = [...new Set([...prev.keys(), ...seen.keys()])]
  const states: GatewayState[] = []
  const lost: string[] = []
  const back: string[] = []
  const forget: string[] = []
  for (const ip of ips) {
    const before = prev.get(ip)
    const g = seen.get(ip)
    const answered = !!g && g.received > 0
    const misses = answered ? 0 : (before?.misses ?? 0) + 1
    if (!g && misses >= FORGET_AFTER) {
      forget.push(ip)
      continue
    }
    const up = answered ? true : misses >= DOWN_AFTER ? false : (before?.up ?? true)
    if (before && before.up && !up) lost.push(ip)
    if (before && !before.up && up) back.push(ip)
    states.push({ ip, up, misses })
  }
  return { states, lost, back, forget }
}

/** A gateway named after its carrier: the site's only link, or the one whose public IP shares the /24; else its IP. */
export function carrierName(carriers: ManagedCarrier[], ip: string): string {
  if (carriers.length === 1 && carriers[0].name.trim()) return carriers[0].name.trim()
  const net = ip.split(".").slice(0, 3).join(".")
  return carriers.find((c) => /^\d+\.\d+\.\d+\.\d+$/.test(c.ip.trim()) && c.ip.split(".").slice(0, 3).join(".") === net)?.name.trim() || ip
}

const KIND_WORD: Record<DeviceKind, string> = { modem: "módem", router: "router", switch: "switch", ap: "access point", controlador: "controlador" }
/** More than this many devices in one message: counted by kind instead of named. */
const NAMED_MAX = 5

export const deviceName = (d: Device) => `${d.location.trim() || d.model.trim() || KIND_WORD[d.kind]}${d.ip ? ` (${d.ip})` : ""}`

function list(ds: Device[]): string {
  if (ds.length <= NAMED_MAX) return ds.map(deviceName).join(", ")
  const counts = new Map<DeviceKind, number>()
  for (const d of ds) counts.set(d.kind, (counts.get(d.kind) ?? 0) + 1)
  return [...counts].sort((a, b) => b[1] - a[1]).map(([k, n]) => `${n} ${KIND_WORD[k]}`).join(", ")
}

/** One message for a report, whatever the number of devices (a power cut on a floor drops 30 APs at once). */
export function alertText(siteName: string, wentDown: Device[], cameUp: Device[]): string | null {
  const parts: string[] = []
  if (wentDown.length) parts.push(`🔴 sin respuesta: ${list(wentDown)}`)
  if (cameUp.length) parts.push(`🟢 de vuelta: ${list(cameUp)}`)
  return parts.length ? `${siteName}: ${parts.join(" · ")}` : null
}

export type Uptime = { d1: number | null; d7: number | null; d30: number | null }
type Packed = Record<string, unknown>

/**
 * Each device's share of answered reports over the last 1, 7 and 30 days, from the 5-minute rows (14 days: { id:
 * [rtt, loss] }, answered = loss < 1) and the hourly rows ({ id: [up %, rtt] }, each worth the 12 reports it rolled up).
 */
export function uptimeOf(rows: { bucket: string; data: Packed }[], hourly: { hour: string; data: Packed }[], now = Date.now()): Record<string, Uptime> {
  const acc = new Map<string, { d1: [number, number]; d7: [number, number]; d30: [number, number] }>()
  const add = (id: string, age: number, up: number, n: number) => {
    const a = acc.get(id) ?? { d1: [0, 0], d7: [0, 0], d30: [0, 0] }
    for (const [k, days] of [["d1", 1], ["d7", 7], ["d30", 30]] as const)
      if (age <= days * 86400000) {
        a[k][0] += up
        a[k][1] += n
      }
    acc.set(id, a)
  }
  for (const r of rows) {
    const age = now - Date.parse(r.bucket)
    for (const [id, v] of Object.entries(r.data)) if (Array.isArray(v) && typeof v[1] === "number") add(id, age, v[1] < 1 ? 1 : 0, 1)
  }
  for (const h of hourly) {
    const age = now - Date.parse(h.hour)
    for (const [id, v] of Object.entries(h.data)) if (Array.isArray(v) && typeof v[0] === "number") add(id, age, (v[0] / 100) * 12, 12)
  }
  const share = ([up, n]: [number, number]) => (n ? up / n : null)
  return Object.fromEntries([...acc].map(([id, a]) => [id, { d1: share(a.d1), d7: share(a.d7), d30: share(a.d30) }]))
}
