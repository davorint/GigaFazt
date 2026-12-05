/** A managed network's edge router: the WispDavor router linked to it and its number in the WireGuard tunnel. */
import "server-only"
import { getPool } from "../db/client"
import { listRouters, type Router } from "../wispdavor/routers-server"

export async function edgeRouterOf(siteId: string): Promise<{ router: Router; n: number | null } | null> {
  const router = (await listRouters()).find((r) => r.managedSiteId === siteId)
  if (!router) return null
  const t = (await getPool().query(`select n from router_tunnels where router_id = $1`, [router.id])).rows[0] as { n: number } | undefined
  return { router, n: t?.n ?? null }
}
