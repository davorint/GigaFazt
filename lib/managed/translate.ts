/**
 * Reaching every managed network through one VPN although most of them use the same addresses (192.168.1.0/24…): each
 * site's edge router translates its LANs (netmap) into a block of its own inside 10.80.0.0/12. The site with tunnel
 * number n gets the /20 that starts at /24 number 16·n: 16 slots of /24, a LAN taking 1 (up to /24), 2 (/23) or 4 (/22)
 * aligned slots. A staff laptop on the VPN opens 10.80.x.y and lands on the real device.
 */
import type { Lan } from "./model"

export const SITE_NET = "10.80.0.0/12"
export const SLOTS_PER_SITE = 16
const BASE = (10 << 24) | (80 << 16)

const toInt = (ip: string): number | null => {
  const p = ip.split(".")
  if (p.length !== 4 || p.some((x) => !/^\d{1,3}$/.test(x) || Number(x) > 255)) return null
  return ((Number(p[0]) << 24) >>> 0) + (Number(p[1]) << 16) + (Number(p[2]) << 8) + Number(p[3])
}
const toIp = (n: number) => [n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255].join(".")

/** Network address and prefix of a CIDR (the address is masked), or null. */
export function parseCidr(cidr: string): { net: number; prefix: number } | null {
  const m = /^([\d.]+)\/(\d{1,2})$/.exec(cidr.trim())
  if (!m) return null
  const ip = toInt(m[1])
  const prefix = Number(m[2])
  if (ip === null || prefix > 32) return null
  const mask = prefix === 0 ? 0 : (0xffffffff << (32 - prefix)) >>> 0
  return { net: (ip & mask) >>> 0, prefix }
}

/** The CIDR with its network address ("192.168.5.7/24" → "192.168.5.0/24"), or null. */
export function networkOf(cidr: string): string | null {
  const c = parseCidr(cidr)
  return c ? `${toIp(c.net)}/${c.prefix}` : null
}

/** /24 slots a subnet takes: 1 up to /24, 2 for /23, 4 for /22; null when larger or not a CIDR. */
export function slotsNeeded(cidr: string): number | null {
  const c = parseCidr(cidr)
  if (!c || c.prefix < 22) return null
  return c.prefix >= 24 ? 1 : 2 ** (24 - c.prefix)
}

const blockStart = (n: number) => (BASE + n * SLOTS_PER_SITE * 256) >>> 0
export const siteBlock = (n: number) => `${toIp(blockStart(n))}/20`
export const translatedBase = (n: number, slot: number) => toIp(blockStart(n) + slot * 256)

/** The address a real one has through the VPN; null when it isn't in the LAN or the LAN has no slot. */
export function translatedIp(n: number, lan: Pick<Lan, "subnet" | "slot">, realIp: string): string | null {
  const c = parseCidr(lan.subnet)
  const ip = toInt(realIp)
  if (!c || ip === null || lan.slot === null) return null
  const size = 2 ** (32 - c.prefix)
  if (ip < c.net || ip >= c.net + size) return null
  // Smaller than a /24 keeps its offset inside the /24 it belongs to, so the last octet stays the same.
  const offset = c.prefix >= 24 ? ip & 255 : ip - c.net
  return toIp(blockStart(n) + lan.slot * 256 + offset)
}

/** The translated block of a LAN as CIDR (same prefix as the real subnet), or null. */
export function translatedCidr(n: number, lan: Pick<Lan, "subnet" | "slot">): string | null {
  const c = parseCidr(lan.subnet)
  if (!c || !slotsNeeded(lan.subnet) || lan.slot === null) return null
  return `${toIp(blockStart(n) + lan.slot * 256 + (c.prefix >= 24 ? c.net & 255 : 0))}/${c.prefix}`
}

export type Refusal = { lanId: string; reason: "invalid" | "too-big" | "overlap" | "full" }

/**
 * Slots for every LAN: the ones it has stay; the rest take the first free aligned run in order. A LAN whose real
 * subnet overlaps an earlier one, larger than /22, not a CIDR, or with no room left keeps no slot and is reported.
 */
export function allocate(lans: Lan[]): { lans: Lan[]; refused: Refusal[] } {
  const used = new Set<number>()
  const refused: Refusal[] = []
  const nets: { net: number; size: number }[] = []
  const valid = new Map<string, Refusal["reason"] | "ok">()
  for (const l of lans) {
    const c = parseCidr(l.subnet)
    if (!c) valid.set(l.id, "invalid")
    else if (c.prefix < 22) valid.set(l.id, "too-big")
    else {
      const size = 2 ** (32 - c.prefix)
      if (nets.some((x) => c.net < x.net + x.size && x.net < c.net + size)) valid.set(l.id, "overlap")
      else {
        nets.push({ net: c.net, size })
        valid.set(l.id, "ok")
      }
    }
  }
  const fits = (slot: number, need: number) => slot % need === 0 && slot + need <= SLOTS_PER_SITE && Array.from({ length: need }, (_, i) => slot + i).every((s) => !used.has(s))
  const take = (slot: number, need: number) => Array.from({ length: need }, (_, i) => used.add(slot + i))
  // Kept slots first, so a new LAN never takes the place of one already pasted on the router.
  const out = lans.map((l) => ({ ...l }))
  for (const l of out) {
    const need = slotsNeeded(l.subnet)
    if (valid.get(l.id) !== "ok" || !need || l.slot === null) continue
    if (fits(l.slot, need)) take(l.slot, need)
    else l.slot = null
  }
  for (const l of out) {
    const v = valid.get(l.id)
    if (v !== "ok") {
      l.slot = null
      refused.push({ lanId: l.id, reason: v ?? "invalid" })
      continue
    }
    if (l.slot !== null) continue
    const need = slotsNeeded(l.subnet)!
    const slot = Array.from({ length: SLOTS_PER_SITE }, (_, i) => i).find((s) => fits(s, need))
    if (slot === undefined) refused.push({ lanId: l.id, reason: "full" })
    else {
      take(slot, need)
      l.slot = slot
    }
  }
  return { lans: out, refused }
}
