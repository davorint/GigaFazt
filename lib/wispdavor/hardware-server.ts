/** Router hardware and carrier traffic on the server (rules in lib/wispdavor/hardware.ts). Server code only. */
import "server-only"
import { getPool } from "../db/client"
import { decodeSite, siteLabel } from "../sites/model"
import { KEEP_5M_DAYS, KEEP_HOURLY_DAYS, ifDelta, rollRange, type Range } from "./hardware"
import type { Report } from "./routers"
import { peers } from "./tunnel-server"
import { forwardPorts, peerIp, WG_IFACE } from "./tunnel"

const BUCKET_MS = 5 * 60 * 1000
/** Counters across a gap longer than this (the router was silent) can't be placed in time: not counted. */
const MAX_GAP_MS = 25 * 60 * 1000

/** Saves one report's hardware, interface growth and tunnel handshake. */
export async function recordHardware(routerId: string, bucket: Date, report: Pick<Report, "hw" | "ifaces" | "handshake">): Promise<void> {
  const pool = getPool()
  const h = report.hw
  if (h)
    await pool.query(
      `insert into router_hw (router_id, bucket, cpu, mem_used, mem_total, hdd_used, hdd_total, uptime, temp, volt) values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
       on conflict (router_id, bucket) do update set cpu = excluded.cpu, mem_used = excluded.mem_used, mem_total = excluded.mem_total, hdd_used = excluded.hdd_used,
         hdd_total = excluded.hdd_total, uptime = excluded.uptime, temp = excluded.temp, volt = excluded.volt`,
      [routerId, bucket, h.cpu, h.memUsed, h.memTotal, h.hddUsed, h.hddTotal, h.uptime, h.temp, h.volt]
    )
  if (report.ifaces.length) {
    const last = new Map(
      ((await pool.query(`select name, rx_last, tx_last, seen_at from router_ifaces where router_id = $1`, [routerId])).rows as { name: string; rx_last: string; tx_last: string; seen_at: Date }[]).map((r) => [r.name, r])
    )
    const rows: { name: string; bucket: string; rx: number; tx: number }[] = []
    for (const i of report.ifaces) {
      const l = last.get(i.name)
      const gap = l ? Date.now() - l.seen_at.getTime() : Infinity
      const d = gap <= MAX_GAP_MS ? ifDelta(l && { rx: Number(l.rx_last), tx: Number(l.tx_last) }, i) : { rx: 0, tx: 0 }
      if (!d.rx && !d.tx) continue
      // A 10-minute report covers two 5-minute slots: shared evenly (the first slot takes the remainder).
      const slots = Math.min(5, Math.max(1, Math.round(gap / BUCKET_MS)))
      for (let k = 0; k < slots; k++) {
        const share = (n: number) => (k === 0 ? n - Math.floor(n / slots) * (slots - 1) : Math.floor(n / slots))
        rows.push({ name: i.name, bucket: new Date(bucket.getTime() - k * BUCKET_MS).toISOString(), rx: share(d.rx), tx: share(d.tx) })
      }
    }
    if (rows.length)
      await pool.query(
        `insert into router_if_5m (router_id, name, bucket, rx, tx) select $1, n, b, rx, tx from unnest($2::text[], $3::timestamptz[], $4::bigint[], $5::bigint[]) as x(n, b, rx, tx)
         on conflict (router_id, name, bucket) do update set rx = router_if_5m.rx + excluded.rx, tx = router_if_5m.tx + excluded.tx`,
        [routerId, rows.map((r) => r.name), rows.map((r) => r.bucket), rows.map((r) => String(r.rx)), rows.map((r) => String(r.tx))]
      )
    await pool.query(
      `insert into router_ifaces (router_id, name, rx_last, tx_last, running, seen_at) select $1, n, rx, tx, ru, now() from unnest($2::text[], $3::bigint[], $4::bigint[], $5::boolean[]) as x(n, rx, tx, ru)
       on conflict (router_id, name) do update set rx_last = excluded.rx_last, tx_last = excluded.tx_last, running = excluded.running, seen_at = now()`,
      [routerId, report.ifaces.map((i) => i.name), report.ifaces.map((i) => String(i.rx)), report.ifaces.map((i) => String(i.tx)), report.ifaces.map((i) => i.running)]
    )
  }
  if (report.handshake) await pool.query(`update router_tunnels set last_handshake = $2, handshake_at = now() where router_id = $1`, [routerId, report.handshake])
}

/**
 * Daily: every finished hour still held in 5-minute rows (13 days) rolled again (recomputed, so a run that failed or
 * ran twice leaves no gap and counts nothing twice), then 5-minute rows older than 14 days and hourly older than 183 days go.
 */
export async function hardwareRetention(): Promise<void> {
  const pool = getPool()
  await pool.query(
    `insert into router_hw_hourly (router_id, hour, cpu_avg, cpu_max, mem_used, mem_total, hdd_used, hdd_total, temp_max, volt_min)
       select router_id, date_trunc('hour', bucket), avg(cpu), max(cpu), avg(mem_used)::bigint, max(mem_total), max(hdd_used), max(hdd_total), max(temp), min(volt)
         from router_hw where bucket >= date_trunc('hour', now()) - interval '${KEEP_5M_DAYS - 1} days' and bucket < date_trunc('hour', now()) group by 1, 2
     on conflict (router_id, hour) do update set cpu_avg = excluded.cpu_avg, cpu_max = excluded.cpu_max, mem_used = excluded.mem_used, mem_total = excluded.mem_total,
       hdd_used = excluded.hdd_used, hdd_total = excluded.hdd_total, temp_max = excluded.temp_max, volt_min = excluded.volt_min`
  )
  await pool.query(
    `insert into router_if_hourly (router_id, name, hour, rx, tx, rx_peak, tx_peak)
       select router_id, name, date_trunc('hour', bucket), sum(rx), sum(tx), max(rx), max(tx)
         from router_if_5m where bucket >= date_trunc('hour', now()) - interval '${KEEP_5M_DAYS - 1} days' and bucket < date_trunc('hour', now()) group by 1, 2, 3
     on conflict (router_id, name, hour) do update set rx = excluded.rx, tx = excluded.tx, rx_peak = excluded.rx_peak, tx_peak = excluded.tx_peak`
  )
  await pool.query(`delete from router_hw where bucket < now() - interval '${KEEP_5M_DAYS} days'`)
  await pool.query(`delete from router_if_5m where bucket < now() - interval '${KEEP_5M_DAYS} days'`)
  await pool.query(`delete from router_hw_hourly where hour < now() - interval '${KEEP_HOURLY_DAYS} days'`)
  await pool.query(`delete from router_if_hourly where hour < now() - interval '${KEEP_HOURLY_DAYS} days'`)
}

export type HwPoint = { t: string; cpu: number; cpuMax: number; mem: number; memTotal: number; hdd: number; hddTotal: number; temp: number | null; volt: number | null }
export type IfPoint = { t: string; rxBps: number; txBps: number; rxPeakBps: number; txPeakBps: number }
export type WgRouter = { id: string; name: string; site: string; lastSeenAt: string; pollMinutes: number }
export type WgView = {
  routers: WgRouter[]
  router: WgRouter | null
  latest: (HwPoint & { uptime: number | null }) | null
  hw: HwPoint[]
  ifaces: { name: string; tunnel: boolean; running: boolean; seenAt: string; carrier: string; downMbps: number | null; upMbps: number | null; series: IfPoint[] }[]
  tunnel: { n: number; ip: string; publicKey: string; restPort: number; apiPort: number; usingTunnel: boolean; handshake: string; handshakeAt: string } | null
}

const iso = (d: unknown) => (d instanceof Date ? d.toISOString() : "")
const n = (v: unknown) => (v === null || v === undefined ? null : Number(v))

/** The page's data for one router (or the first one) over a range. */
export async function wireguardView(routerId: string, range: Range): Promise<WgView> {
  const pool = getPool()
  const siteRows = (await pool.query(`select id, data from sites where deleted_at is null`)).rows as { id: string; data: unknown }[]
  const sites = new Map(siteRows.flatMap((r) => { const s = decodeSite(r.data); return s ? [[r.id, s] as const] : [] }))
  const routers: WgRouter[] = ((await pool.query(`select id, name, site_id, last_seen_at, poll_minutes from routers order by name`)).rows as Record<string, unknown>[]).map((r) => ({
    id: String(r.id),
    name: String(r.name),
    site: (() => { const s = sites.get(String(r.site_id)); return s ? siteLabel(s) : "" })(),
    lastSeenAt: iso(r.last_seen_at),
    pollMinutes: Number(r.poll_minutes),
  }))
  const router = routers.find((r) => r.id === routerId) ?? routers[0] ?? null
  if (!router) return { routers, router: null, latest: null, hw: [], ifaces: [], tunnel: null }
  const id = router.id
  const { hours, hourly } = rollRange(range)
  const since = new Date(Date.now() - hours * 3600 * 1000)

  const l = (await pool.query(`select * from router_hw where router_id = $1 order by bucket desc limit 1`, [id])).rows[0] as Record<string, unknown> | undefined
  const latest = l ? { t: iso(l.bucket), cpu: Number(l.cpu), cpuMax: Number(l.cpu), mem: Number(l.mem_used), memTotal: Number(l.mem_total), hdd: Number(l.hdd_used), hddTotal: Number(l.hdd_total), temp: n(l.temp), volt: n(l.volt), uptime: n(l.uptime) } : null

  // Hourly ranges: rolled hours, then the hours not rolled yet straight from the 5-minute rows.
  const hwSql = hourly
    ? `with h as (select hour as t, cpu_avg as cpu, cpu_max, mem_used, mem_total, hdd_used, hdd_total, temp_max as temp, volt_min as volt from router_hw_hourly where router_id = $1 and hour >= $2),
            m as (select coalesce(max(t), $2::timestamptz - interval '1 hour') as last from h)
       select * from h union all
       select date_trunc('hour', bucket), avg(cpu), max(cpu), avg(mem_used)::bigint, max(mem_total), max(hdd_used), max(hdd_total), max(temp), min(volt)
         from router_hw, m where router_id = $1 and bucket >= m.last + interval '1 hour' and bucket >= $2 group by 1 order by 1`
    : `select bucket as t, cpu, cpu as cpu_max, mem_used, mem_total, hdd_used, hdd_total, temp, volt from router_hw where router_id = $1 and bucket >= $2 order by bucket`
  const hw: HwPoint[] = ((await pool.query(hwSql, [id, since])).rows as Record<string, unknown>[]).map((r) => ({
    t: iso(r.t),
    cpu: Math.round(Number(r.cpu) * 10) / 10,
    cpuMax: Number(r.cpu_max),
    mem: Number(r.mem_used),
    memTotal: Number(r.mem_total),
    hdd: Number(r.hdd_used),
    hddTotal: Number(r.hdd_total),
    temp: n(r.temp),
    volt: n(r.volt),
  }))

  const ifSql = hourly
    ? `with h as (select name, hour as t, rx, tx, rx_peak, tx_peak from router_if_hourly where router_id = $1 and hour >= $2),
            m as (select coalesce(max(t), $2::timestamptz - interval '1 hour') as last from h)
       select name, t, rx, tx, rx_peak, tx_peak, 3600 as secs from h union all
       select name, date_trunc('hour', bucket), sum(rx), sum(tx), max(rx), max(tx), 3600 from router_if_5m, m where router_id = $1 and bucket >= m.last + interval '1 hour' and bucket >= $2 group by 1, 2 order by 2`
    : `select name, bucket as t, rx, tx, rx as rx_peak, tx as tx_peak, 300 as secs from router_if_5m where router_id = $1 and bucket >= $2 order by bucket`
  const series = new Map<string, IfPoint[]>()
  for (const r of (await pool.query(ifSql, [id, since])).rows as Record<string, unknown>[]) {
    const secs = Number(r.secs)
    const bps = (b: unknown, s: number) => Math.round((Number(b) * 8) / s)
    const list = series.get(String(r.name)) ?? []
    list.push({ t: iso(r.t), rxBps: bps(r.rx, secs), txBps: bps(r.tx, secs), rxPeakBps: bps(r.rx_peak, 300), txPeakBps: bps(r.tx_peak, 300) })
    series.set(String(r.name), list)
  }
  const ifRows = (await pool.query(`select name, running, seen_at from router_ifaces where router_id = $1 and seen_at > now() - interval '${KEEP_HOURLY_DAYS} days' order by name`, [id])).rows as { name: string; running: boolean; seen_at: Date }[]
  // The carrier: when the deployment has a single link and the router a single carrier interface, that link (speed for
  // the % of use); otherwise the interface is shown by its name.
  const siteId = ((await pool.query(`select site_id from routers where id = $1`, [id])).rows[0] as { site_id: string } | undefined)?.site_id ?? ""
  const links = sites.get(siteId)?.rooms.flatMap((r) => r.carriers) ?? []
  const carriers = ifRows.filter((r) => r.name !== WG_IFACE)
  const ifaces = ifRows.map((r) => {
    const one = links.length === 1 && carriers.length === 1 && r.name !== WG_IFACE ? links[0] : null
    return { name: r.name, tunnel: r.name === WG_IFACE, running: r.running, seenAt: iso(r.seen_at), carrier: one?.name.trim() ?? "", downMbps: one?.downMbps ?? null, upMbps: one?.upMbps ?? null, series: series.get(r.name) ?? [] }
  })

  const p = (await peers()).find((x) => x.routerId === id && x.inTunnel)
  const t = p ? ((await pool.query(`select last_handshake, handshake_at from router_tunnels where router_id = $1`, [id])).rows[0] as { last_handshake: string; handshake_at: Date | null } | undefined) : undefined
  const tunnel = p ? { n: p.n, ip: peerIp(p.n), publicKey: p.publicKey, restPort: forwardPorts(p.n).rest, apiPort: forwardPorts(p.n).api, usingTunnel: p.usingTunnel, handshake: t?.last_handshake ?? "", handshakeAt: iso(t?.handshake_at) } : null
  return { routers, router, latest, hw, ifaces, tunnel }
}
