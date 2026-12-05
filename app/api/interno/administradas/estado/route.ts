import type { NextRequest } from "next/server"
import { getPool, hasDatabase } from "@/lib/db/client"
import { canChangeRouters, json, requireArea, requireInterno } from "@/lib/internal-api"
import { accessScript } from "@/lib/managed/access"
import { candidates, othersCount } from "@/lib/managed/discovery"
import { loadSeen } from "@/lib/managed/discovery-server"
import { carrierName, uptimeOf } from "@/lib/managed/monitor"
import { loadManagedSite } from "@/lib/managed/monitor-server"
import { edgeRouterOf } from "@/lib/managed/router-server"
import { listSlots } from "@/lib/managed/secrets-server"
import { isOnline } from "@/lib/wispdavor/routers"

const ID = /^[\w-]{6,64}$/

/**
 * GET /api/interno/administradas/estado?sitio=<id>: what a managed network's sheet shows live, read when it opens and
 * on "Actualizar" (never on a timer): the edge router, each device's state and uptime, the carriers, what was found on
 * the LAN, which logins exist (never their values) and the router's access script. Admins and Oficina.
 */
export async function GET(request: NextRequest) {
  const denied = (await requireInterno(request)) ?? (await requireArea(request, "managed"))
  if (denied) return denied
  if (!hasDatabase()) return json({ error: "no-database" }, 503)
  const id = request.nextUrl.searchParams.get("sitio") ?? ""
  if (!ID.test(id)) return json({ error: "bad-input" }, 400)
  try {
    const pool = getPool()
    const site = await loadManagedSite(id)
    const [edge, states, rows, hourly, seen, slots, canReveal] = await Promise.all([
      edgeRouterOf(id),
      pool.query(`select device_id, ip, up, misses, rtt, loss, changed_at, seen_at from managed_device_state where site_id = $1`, [id]),
      pool.query(`select bucket, data from managed_pings_5m where site_id = $1 and bucket > now() - interval '14 days'`, [id]),
      pool.query(`select hour, data from managed_pings_hourly where site_id = $1 and hour > now() - interval '30 days'`, [id]),
      loadSeen(id),
      listSlots(id),
      canChangeRouters(request),
    ])
    type S = { device_id: string; ip: string; up: boolean; misses: number; rtt: number | null; loss: number | null; changed_at: Date; seen_at: Date }
    const all = states.rows as S[]
    const view = (s: S) => ({ deviceId: s.device_id, ip: s.ip, up: s.up, rtt: s.rtt, loss: s.loss, changedAt: s.changed_at.toISOString(), seenAt: s.seen_at.toISOString() })
    return json({
      ok: true,
      router: edge ? { id: edge.router.id, name: edge.router.name, lastSeenAt: edge.router.lastSeenAt, online: isOnline(edge.router.lastSeenAt, edge.router.pollScript), n: edge.n } : null,
      devices: all.filter((s) => s.device_id !== "router" && !s.device_id.startsWith("gw:")).map(view),
      carriers: all.filter((s) => s.device_id.startsWith("gw:")).map((s) => ({ ...view(s), name: site ? carrierName(site.carriers, s.ip) : s.ip })),
      uptime: uptimeOf(
        (rows.rows as { bucket: Date; data: Record<string, unknown> }[]).map((r) => ({ bucket: r.bucket.toISOString(), data: r.data })),
        (hourly.rows as { hour: Date; data: Record<string, unknown> }[]).map((r) => ({ hour: r.hour.toISOString(), data: r.data }))
      ),
      candidates: site ? candidates(seen, site) : [],
      others: site ? othersCount(seen, site) : 0,
      slots,
      canReveal,
      access: site && edge?.n != null ? accessScript(site, edge.n) : "",
    })
  } catch {
    return json({ error: "server" }, 500)
  }
}
