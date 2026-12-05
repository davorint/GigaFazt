/** What an edge router saw on its LAN, kept per site and MAC (latest only; rows unseen 30 days go in the daily job). */
import "server-only"
import { getPool } from "../db/client"
import type { SeenLine } from "../wispdavor/routers"
import { mergeSeen, type SeenRow } from "./discovery"

export async function recordSeen(siteId: string, lines: SeenLine[]): Promise<number> {
  const rows = mergeSeen(lines)
  if (!rows.length) return 0
  await getPool().query(
    `insert into managed_seen (site_id, mac, ip, iface, host, identity, platform, neighbor, static, first_seen, last_seen)
       select $1, m, i, f, h, d, p, n, s, now(), now() from unnest($2::text[], $3::text[], $4::text[], $5::text[], $6::text[], $7::text[], $8::boolean[], $9::boolean[]) as x(m, i, f, h, d, p, n, s)
     on conflict (site_id, mac) do update set
       ip = coalesce(nullif(excluded.ip, ''), managed_seen.ip), iface = coalesce(nullif(excluded.iface, ''), managed_seen.iface),
       host = coalesce(nullif(excluded.host, ''), managed_seen.host), identity = coalesce(nullif(excluded.identity, ''), managed_seen.identity),
       platform = coalesce(nullif(excluded.platform, ''), managed_seen.platform), neighbor = excluded.neighbor or managed_seen.neighbor,
       static = excluded.static, last_seen = now()`,
    [siteId, rows.map((r) => r.mac), rows.map((r) => r.ip), rows.map((r) => r.iface), rows.map((r) => r.host), rows.map((r) => r.identity), rows.map((r) => r.platform), rows.map((r) => r.neighbor), rows.map((r) => r.static)]
  )
  return rows.length
}

export async function loadSeen(siteId: string): Promise<SeenRow[]> {
  const rows = (await getPool().query(`select * from managed_seen where site_id = $1 order by last_seen desc limit 3000`, [siteId])).rows as { mac: string; ip: string; iface: string; host: string; identity: string; platform: string; neighbor: boolean; static: boolean; last_seen: Date }[]
  return rows.map((r) => ({ mac: r.mac, ip: r.ip, iface: r.iface, host: r.host, identity: r.identity, platform: r.platform, neighbor: r.neighbor, static: r.static, lastSeen: r.last_seen.toISOString() }))
}
