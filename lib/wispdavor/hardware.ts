/**
 * Router hardware and carrier traffic (Equipos de Telecom → WireGuard, owner 2026-11-28: "hardware use and the
 * traffic for the carriers", kept 6 months). The agent adds to its report (lib/wispdavor/routers.ts):
 *   r;cpu;freeMem;totalMem;freeHdd;totalHdd;uptime;temp;volt   /system resource + /system health (temp/volt empty
 *                                                             when the board has no sensor, e.g. a CHR)
 *   i;name;rx;tx;running                                      each interface holding a default route (the carriers)
 *                                                             and the tunnel interface, byte counters since boot
 *   w;lastHandshake                                           the tunnel peer's last handshake (RouterOS time)
 * Stored as 5-minute rows kept 14 days and hourly rows kept 183 days (lib/wispdavor/hardware-server.ts).
 */
import { safe } from "./routers"

export const MAX_IFACES = 16
export const KEEP_5M_DAYS = 14
export const KEEP_HOURLY_DAYS = 183

export type HwReading = { cpu: number; memUsed: number; memTotal: number; hddUsed: number; hddTotal: number; uptime: number | null; temp: number | null; volt: number | null }
export type IfReading = { name: string; rx: number; tx: number; running: boolean }

/** RouterOS times: "45s", "3h2m1s", "1w2d03:04:05", "2d00:00:01", "03:04:05" → seconds; null when unreadable. */
export function parseUptime(s: string): number | null {
  const v = s.trim()
  if (!v) return null
  const m = /^(?:(\d+)w)?(?:(\d+)d)?(?:(\d+):(\d+):(\d+)|(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?)$/.exec(v)
  if (!m || m.slice(1).every((x) => x === undefined)) return null
  const n = (x: string | undefined) => Number(x ?? 0)
  return n(m[1]) * 604800 + n(m[2]) * 86400 + (n(m[3]) + n(m[6])) * 3600 + (n(m[4]) + n(m[7])) * 60 + n(m[5]) + n(m[8])
}

const int = (s: string | undefined) => (s !== undefined && /^\d{1,18}$/.test(s.trim()) ? Number(s.trim()) : null)
const real = (s: string | undefined) => {
  const v = (s ?? "").trim().replace(/[^\d.-]/g, "")
  return v && Number.isFinite(Number(v)) ? Number(v) : null
}

/** An "r" line's fields (f[0] = "r"); null when malformed. */
export function parseHw(f: string[]): HwReading | null {
  const [cpu, fm, tm, fh, th] = [int(f[1]), int(f[2]), int(f[3]), int(f[4]), int(f[5])]
  if (cpu === null || fm === null || tm === null || fh === null || th === null) return null
  if (cpu > 100 || fm > tm || fh > th) return null
  return { cpu, memUsed: tm - fm, memTotal: tm, hddUsed: th - fh, hddTotal: th, uptime: parseUptime(f[6] ?? ""), temp: real(f[7]), volt: real(f[8]) }
}

/** An "i" line's fields; null when malformed or the name isn't safe. */
export function parseIf(f: string[]): IfReading | null {
  const rx = int(f[2])
  const tx = int(f[3])
  if (!f[1] || !safe(f[1]) || rx === null || tx === null) return null
  return { name: f[1], rx, tx, running: f[4] === "true" || f[4] === "yes" }
}

/** Bytes since the last report: a counter that went down (reboot, reset) counts what it has now; the first sighting 0. */
export function ifDelta(last: { rx: number; tx: number } | undefined, now: { rx: number; tx: number }): { rx: number; tx: number } {
  if (!last) return { rx: 0, tx: 0 }
  return { rx: now.rx >= last.rx ? now.rx - last.rx : now.rx, tx: now.tx >= last.tx ? now.tx - last.tx : now.tx }
}

export const RANGES = ["24h", "7d", "30d", "6m"] as const
export type Range = (typeof RANGES)[number]
export const rangeOf = (v: unknown): Range | null => ((RANGES as readonly unknown[]).includes(v) ? (v as Range) : null)

/** How far back a range goes and whether it reads the hourly rows. */
export function rollRange(r: Range): { hours: number; hourly: boolean } {
  if (r === "24h") return { hours: 24, hourly: false }
  if (r === "7d") return { hours: 168, hourly: false }
  if (r === "30d") return { hours: 720, hourly: true }
  return { hours: KEEP_HOURLY_DAYS * 24, hourly: true }
}

/**
 * The agent's block (RouterOS 7): kept in $xl, apart like the gateway lines, so a report rebuilt without traffic still
 * carries it. Every get in its own :do (a board without health, a route without immediate-gw, a missing tunnel).
 */
export const AGENT_HW_LINES: string[] = [
  "# Equipos de Telecom → WireGuard: hardware (CPU, memoria, disco, uptime, temperatura, voltaje) y contadores de cada",
  "# interfaz con ruta por defecto (los carriers) y del túnel.",
  ':local xl ""',
  ":do {",
  '  :local tp ""',
  '  :local vo ""',
  "  :do { :foreach h in=[/system health find] do={ :local hn [/system health get $h name]; :local hv [:tostr [/system health get $h value]]; :if ($tp = \"\" and ($hn = \"temperature\" or $hn = \"cpu-temperature\" or $hn = \"board-temperature1\")) do={ :set tp $hv }; :if ($vo = \"\" and $hn = \"voltage\") do={ :set vo $hv } } } on-error={}",
  '  :set xl ("r;" . [/system resource get cpu-load] . ";" . [/system resource get free-memory] . ";" . [/system resource get total-memory] . ";" . [/system resource get free-hdd-space] . ";" . [/system resource get total-hdd-space] . ";" . [:tostr [/system resource get uptime]] . ";" . $tp . ";" . $vo . "\\n")',
  "} on-error={}",
  ':local ifs ","',
  ":foreach g in=[/ip route find where dst-address=0.0.0.0/0] do={",
  '  :local ig ""',
  "  :do { :set ig [:tostr [/ip route get $g immediate-gw]] } on-error={}",
  '  :if ($ig = "") do={ :do { :set ig [:tostr [/ip route get $g gateway]] } on-error={} }',
  "  # ip%interface: the interface after the %; a gateway written as an interface name is that interface.",
  '  :local pc [:find $ig "%"]',
  '  :if ([:typeof $pc] = "num") do={ :set ig [:pick $ig ($pc + 1) [:len $ig]] }',
  '  :if ([:len [/interface find where name=$ig]] > 0 and [:typeof [:find $ifs ("," . $ig . ",")]] = "nil") do={ :set ifs ($ifs . $ig . ",") }',
  "}",
  ':if ([:len [/interface find where name="wg-gigafazt"]] > 0) do={ :set ifs ($ifs . "wg-gigafazt,") }',
  ':foreach nm in=[:toarray [:pick $ifs 1 ([:len $ifs] - 1)]] do={',
  "  :do {",
  "    :local ii [/interface find where name=$nm]",
  '    :set xl ($xl . "i;" . $nm . ";" . [/interface get ($ii->0) rx-byte] . ";" . [/interface get ($ii->0) tx-byte] . ";" . [/interface get ($ii->0) running] . "\\n")',
  "  } on-error={}",
  "}",
  ':do { :local wp [/interface wireguard peers find where interface="wg-gigafazt"]; :if ([:len $wp] > 0) do={ :set xl ($xl . "w;" . [:tostr [/interface wireguard peers get ($wp->0) last-handshake]] . "\\n") } } on-error={}',
  ":set out ($out . $xl)",
]
