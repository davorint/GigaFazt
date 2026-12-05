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

export type Refusal = { lanId: string; reason: "invalid" | "too-big" | "overlap" | "reserved" | "full" }

/** The VPN's own space: the tunnel and staff (10.77.0.0/23) and the translated blocks (10.80.0.0/12). */
const RESERVED = ["10.77.0.0/23", SITE_NET].map((c) => parseCidr(c)!)
const overlaps = (a: { net: number; size: number }, b: { net: number; size: number }) => a.net < b.net + b.size && b.net < a.net + a.size

/**
 * Slots for every LAN. LANs already holding a slot go first (review 2026-12-05: one pasted on the router is never
 * displaced by an earlier LAN edited to overlap it), then the rest take the first free aligned run in order. A LAN that
 * overlaps another, collides with the VPN's own addresses, is larger than /22, isn't a CIDR, or finds no room keeps no
 * slot and is reported.
 */
export function allocate(lans: Lan[]): { lans: Lan[]; refused: Refusal[] } {
  const used = new Set<number>()
  const nets: { net: number; size: number }[] = []
  const reason = new Map<string, Refusal["reason"]>()
  const out = lans.map((l) => ({ ...l }))
  const fits = (slot: number, need: number) => slot % need === 0 && slot + need <= SLOTS_PER_SITE && Array.from({ length: need }, (_, i) => slot + i).every((x) => !used.has(x))
  const take = (slot: number, need: number) => Array.from({ length: need }, (_, i) => used.add(slot + i))
  // Kept slots first, then the others, each in list order.
  const order = [...out.filter((l) => l.slot !== null), ...out.filter((l) => l.slot === null)]
  for (const l of order) {
    const c = parseCidr(l.subnet)
    if (!c) reason.set(l.id, "invalid")
    else if (c.prefix < 22) reason.set(l.id, "too-big")
    else {
      const me = { net: c.net, size: 2 ** (32 - c.prefix) }
      if (RESERVED.some((r) => overlaps(me, { net: r.net, size: 2 ** (32 - r.prefix) }))) reason.set(l.id, "reserved")
      else if (nets.some((x) => overlaps(me, x))) reason.set(l.id, "overlap")
      else {
        const need = slotsNeeded(l.subnet)!
        const slot = l.slot !== null && fits(l.slot, need) ? l.slot : Array.from({ length: SLOTS_PER_SITE }, (_, i) => i).find((x) => fits(x, need))
        if (slot === undefined) reason.set(l.id, "full")
        else {
          nets.push(me)
          take(slot, need)
          l.slot = slot
          continue
        }
      }
    }
    l.slot = null
  }
  return { lans: out, refused: out.filter((l) => reason.has(l.id)).map((l) => ({ lanId: l.id, reason: reason.get(l.id)! })) }
}
