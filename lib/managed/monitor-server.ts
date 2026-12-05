/**
 * A managed network's edge router report (rules in lib/managed/monitor.ts): device and carrier states, history packed
 * per site and report (never one row per device), the router's list wd-monitor kept equal to the inventory, and one
 * team message per report when something changed (only while the site's alerts are on). Server code only.
 *
 * State rows share managed_device_state: devices by their id, carriers' gateways as "gw:<ip>", the router itself as
 * "router" (its silence is noticed by sweepManagedSilent).
 */
import "server-only"
import { getPool } from "../db/client"
import { sendText } from "../reports/notify"
import type { Report } from "../wispdavor/routers"
import type { Router } from "../wispdavor/routers-server"
import { queueAction } from "../wispdavor/routers-server"
import { decodeManagedSite, managedLabel, monitorTargets, type ManagedSite } from "./model"
import { recordSeen } from "./discovery-server"
import { alertText, carrierName, gatewayStep, step, type DeviceState, type GatewayState, type Uptime } from "./monitor"

const LINK = "/interno/admin/redes-administradas"
const GW = "gw:"
const ROUTER = "router"

type StateRow = { device_id: string; ip: string; up: boolean; misses: number; rtt: number | null; loss: number | null; changed_at: Date }

export async function loadManagedSite(siteId: string): Promise<ManagedSite | null> {
  const row = (await getPool().query(`select data from managed_sites where id = $1 and deleted_at is null`, [siteId])).rows[0] as { data: unknown } | undefined
  return row ? decodeManagedSite(row.data) : null
}

const say = (text: string) => sendText("administradas", `${text}\n${LINK}`).catch(() => undefined)

/** Actions for the router's list, unless the same one is already waiting. */
async function queueList(routerId: string, kind: "monadd" | "mondel", ip: string, deviceId = "") {
  const waiting = await getPool().query(`select 1 from router_actions where router_id = $1 and kind = $2 and "user" = $3 and status in ('pending', 'sent') limit 1`, [routerId, kind, ip])
  if (waiting.rowCount) return
  await queueAction(routerId, { kind, user: ip, arg1: deviceId, arg2: "", arg3: "", arg4: "" }, { by: "WispDavor" }).catch(() => undefined)
}

export async function recordManaged(r: Router, bucket: Date, report: Report): Promise<void> {
  const pool = getPool()
  const site = await loadManagedSite(r.managedSiteId)
  if (!site || site.status === "terminada") return
  const name = managedLabel(site)
  const rows = (await pool.query(`select * from managed_device_state where site_id = $1`, [site.id])).rows as StateRow[]
  const now = new Date().toISOString()

  // The router was silent and reports again.
  const routerRow = rows.find((x) => x.device_id === ROUTER)
  if (routerRow && !routerRow.up) {
    await pool.query(`update managed_device_state set up = true, misses = 0, changed_at = now(), seen_at = now() where site_id = $1 and device_id = $2`, [site.id, ROUTER])
    if (site.alerts) await say(`🟢 ${name}: el router de borde volvió a reportar`)
  }

  // Devices.
  const prev = new Map<string, DeviceState>(rows.filter((x) => x.device_id !== ROUTER && !x.device_id.startsWith(GW)).map((x) => [x.device_id, { deviceId: x.device_id, ip: x.ip, up: x.up, misses: x.misses, rtt: x.rtt, loss: x.loss, changedAt: x.changed_at.toISOString() }]))
  const targets = monitorTargets(site)
  const res = step(prev, targets, report.pings, now)
  if (res.states.length)
    await pool.query(
      `insert into managed_device_state (site_id, device_id, ip, up, misses, rtt, loss, changed_at, seen_at)
         select $1, d, i, u, m, rt, l, c, now() from unnest($2::text[], $3::text[], $4::boolean[], $5::int[], $6::float8[], $7::float8[], $8::timestamptz[]) as x(d, i, u, m, rt, l, c)
       on conflict (site_id, device_id) do update set ip = excluded.ip, up = excluded.up, misses = excluded.misses, rtt = excluded.rtt, loss = excluded.loss, changed_at = excluded.changed_at, seen_at = now()`,
      [site.id, res.states.map((s) => s.deviceId), res.states.map((s) => s.ip), res.states.map((s) => s.up), res.states.map((s) => s.misses), res.states.map((s) => s.rtt), res.states.map((s) => s.loss), res.states.map((s) => s.changedAt)]
    )
  // Devices removed from the inventory or no longer watched leave the states.
  await pool.query(`delete from managed_device_state where site_id = $1 and device_id <> $2 and device_id not like 'gw:%' and not (device_id = any($3::text[]))`, [site.id, ROUTER, targets.map((t) => t.deviceId)])
  for (const t of res.add) await queueList(r.id, "monadd", t.ip, t.deviceId)
  for (const ip of res.remove) await queueList(r.id, "mondel", ip)

  // History: one row per report with every device answered this time.
  const packed = Object.fromEntries(res.states.filter((s) => report.pings.some((p) => p.ip === s.ip)).map((s) => [s.deviceId, [s.rtt, s.loss]]))
  if (Object.keys(packed).length) await pool.query(`insert into managed_pings_5m (site_id, bucket, data) values ($1, $2, $3) on conflict (site_id, bucket) do update set data = excluded.data`, [site.id, bucket.toISOString(), JSON.stringify(packed)])

  // Carriers.
  const gprev = new Map<string, GatewayState>(rows.filter((x) => x.device_id.startsWith(GW)).map((x) => [x.ip, { ip: x.ip, up: x.up, misses: x.misses }]))
  const g = gatewayStep(gprev, report.gateways)
  if (g.forget.length) await pool.query(`delete from managed_device_state where site_id = $1 and device_id = any($2::text[])`, [site.id, g.forget.map((ip) => `${GW}${ip}`)])
  for (const s of g.states) {
    const ping = report.gateways.find((x) => x.ip === s.ip)
    await pool.query(
      `insert into managed_device_state (site_id, device_id, ip, up, misses, rtt, loss, changed_at, seen_at) values ($1, $2, $3, $4, $5, $6, $7, now(), now())
       on conflict (site_id, device_id) do update set up = excluded.up, misses = excluded.misses, rtt = excluded.rtt, loss = excluded.loss, seen_at = now(),
         changed_at = case when managed_device_state.up <> excluded.up then now() else managed_device_state.changed_at end`,
      [site.id, `${GW}${s.ip}`, s.ip, s.up, s.misses, ping?.rtt ?? null, ping ? 1 - ping.received / ping.sent : 1]
    )
  }

  // What the router saw on the LAN (only in a report after a "discover").
  if (report.seen.length) await recordSeen(site.id, report.seen)

  if (!site.alerts) return
  const byId = new Map(site.devices.map((d) => [d.id, d]))
  const text = alertText(name, res.wentDown.map((id) => byId.get(id)!).filter(Boolean), res.cameUp.map((id) => byId.get(id)!).filter(Boolean))
  if (text) await say(text)
  for (const ip of g.lost) await say(`🟠 ${name}: sin ${carrierName(site.carriers, ip)}, trabajando con el respaldo`)
  for (const ip of g.back) await say(`🟢 ${name}: ${carrierName(site.carriers, ip)} de vuelta`)
}

export type SiteSummary = { router: "none" | "silent" | "ok"; down: number }

/** Each managed site's state for the list (one query each for routers and down devices; read when the list opens). */
export async function managedSummary(): Promise<Record<string, SiteSummary>> {
  const pool = getPool()
  const routers = (await pool.query(`select managed_site_id, last_seen_at, poll_script from routers where managed_site_id <> ''`)).rows as { managed_site_id: string; last_seen_at: Date | null; poll_script: number }[]
  const down = (await pool.query(`select site_id, count(*)::int as n from managed_device_state where not up and device_id <> 'router' and device_id not like 'gw:%' group by site_id`)).rows as { site_id: string; n: number }[]
  const out: Record<string, SiteSummary> = {}
  for (const r of routers) {
    const fresh = !!r.last_seen_at && Date.now() - r.last_seen_at.getTime() < 3 * r.poll_script * 60000
    out[r.managed_site_id] = { router: fresh ? "ok" : "silent", down: 0 }
  }
  for (const d of down) if (out[d.site_id]) out[d.site_id].down = d.n
  return out
}

/**
 * Each device's share of answered reports over 1, 7 and 30 days, computed in the database (the same rule as uptimeOf in
 * monitor.ts: a 5-minute sample counts when its loss < 1; an hourly row is worth its 12 reports), so the sheet never
 * pulls weeks of samples into the function (review 2026-12-05).
 */
export async function uptimeFromDb(siteId: string): Promise<Record<string, Uptime>> {
  const rows = (
    await getPool().query(
      `select dev,
              sum(up) filter (where age <= interval '1 day') / nullif(sum(n) filter (where age <= interval '1 day'), 0) as d1,
              sum(up) filter (where age <= interval '7 days') / nullif(sum(n) filter (where age <= interval '7 days'), 0) as d7,
              sum(up) filter (where age <= interval '30 days') / nullif(sum(n) filter (where age <= interval '30 days'), 0) as d30
         from (
           select e.key as dev, now() - p.bucket as age, case when (e.value->>1)::float8 < 1 then 1.0 else 0.0 end as up, 1.0 as n
             from managed_pings_5m p, jsonb_each(p.data) e where p.site_id = $1 and p.bucket > now() - interval '30 days'
           union all
           select e.key, now() - h.hour, (e.value->>0)::float8 / 100 * 12, 12.0
             from managed_pings_hourly h, jsonb_each(h.data) e where h.site_id = $1 and h.hour > now() - interval '30 days'
         ) x group by dev`,
      [siteId]
    )
  ).rows as { dev: string; d1: string | null; d7: string | null; d30: string | null }[]
  const num = (v: string | null) => (v === null ? null : Number(v))
  return Object.fromEntries(rows.map((r) => [r.dev, { d1: num(r.d1), d7: num(r.d7), d30: num(r.d30) }]))
}

/** Edge routers silent 3 of their intervals (under a day): one message each, until they report again. */
export async function sweepManagedSilent(): Promise<number> {
  const pool = getPool()
  const quiet = (await pool.query(
    `select r.managed_site_id from routers r
      where r.managed_site_id <> '' and r.last_seen_at < now() - make_interval(mins => 3 * r.poll_script) and r.last_seen_at > now() - interval '1 day'
        and not exists (select 1 from managed_device_state s where s.site_id = r.managed_site_id and s.device_id = 'router' and not s.up)`
  )).rows as { managed_site_id: string }[]
  let n = 0
  for (const q of quiet) {
    await pool.query(
      `insert into managed_device_state (site_id, device_id, up, misses, changed_at, seen_at) values ($1, 'router', false, 0, now(), now())
       on conflict (site_id, device_id) do update set up = false, changed_at = now()`,
      [q.managed_site_id]
    )
    const site = await loadManagedSite(q.managed_site_id)
    if (site && site.alerts && site.status !== "terminada") {
      n++
      await say(`🚨 ${managedLabel(site)}: sin conexión (ambos carriers, energía o router de borde)`)
    }
  }
  return n
}

/** Daily: 5-minute rows older than 14 days → one row per site and hour (each device's up % and average rtt); hourly kept 183 days; what was seen on a LAN dropped after 30 days unseen. */
export async function managedRetention(): Promise<{ hourly: number; deleted5m: number }> {
  const pool = getPool()
  const hourly = await pool.query(
    `insert into managed_pings_hourly (site_id, hour, data)
       select site_id, h, jsonb_object_agg(dev, jsonb_build_array(up, rtt)) from (
         select p.site_id, date_trunc('hour', p.bucket) as h, e.key as dev,
                round(100.0 * avg(case when (e.value->>1)::float8 < 1 then 1 else 0 end))::int as up,
                avg((e.value->>0)::float8) as rtt
           from managed_pings_5m p, jsonb_each(p.data) e
          where p.bucket < date_trunc('hour', now() - interval '14 days')
          group by 1, 2, 3
       ) x group by 1, 2
     on conflict (site_id, hour) do nothing`
  )
  // Whole hours only (review 2026-12-05): an hour is rolled up once and its 5-minute rows go with it, never half of it.
  const del = await pool.query(`delete from managed_pings_5m where bucket < date_trunc('hour', now() - interval '14 days')`)
  await pool.query(`delete from managed_pings_hourly where hour < now() - interval '183 days'`)
  await pool.query(`delete from managed_seen where last_seen < now() - interval '30 days'`)
  // Every field saved keeps a full copy of the site; Actividad reads 90 days back, older copies go (review 2026-12-05).
  await pool.query(`delete from managed_site_versions where saved_at < now() - interval '90 days'`)
  return { hourly: hourly.rowCount ?? 0, deleted5m: del.rowCount ?? 0 }
}

/** Daily: each reporting edge router lists what it sees on the LAN once (the next report carries it). */
export async function queueDailyDiscover(): Promise<number> {
  const pool = getPool()
  const due = (await pool.query(
    `select r.id from routers r where r.managed_site_id <> '' and r.last_seen_at > now() - make_interval(mins => 3 * r.poll_script)
       and not exists (select 1 from router_actions a where a.router_id = r.id and a.kind = 'discover' and a.created_at > now() - interval '20 hours')`
  )).rows as { id: string }[]
  for (const r of due) await queueAction(r.id, { kind: "discover", user: "lan", arg1: "", arg2: "", arg3: "", arg4: "" }, { by: "WispDavor" })
  return due.length
}
