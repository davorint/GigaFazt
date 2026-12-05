import type { NextRequest } from "next/server"
import { getPool, hasDatabase } from "@/lib/db/client"
import { canChangeRouters, editorOf, json, requireArea, requireInterno } from "@/lib/internal-api"
import { SITE_URL, SITE_URL_CONFIGURED } from "@/lib/site"
import { decodeManagedSite, managedLabel } from "@/lib/managed/model"
import { edgeRouterOf } from "@/lib/managed/router-server"
import { accessScript } from "@/lib/managed/access"
import { agentScript, isOnline } from "@/lib/wispdavor/routers"
import { createRouter, queueAction } from "@/lib/wispdavor/routers-server"
import { addPeer } from "@/lib/wispdavor/tunnel-server"

const ID = /^[\w-]{6,64}$/
const agentUrl = (request: NextRequest) => `${SITE_URL_CONFIGURED ? SITE_URL : new URL(request.url).origin}/api/routers/agente`

/** GET /api/interno/administradas/router?sitio=<id>: the site's edge router, its tunnel number and whether it reports (admins + Oficina). */
export async function GET(request: NextRequest) {
  const denied = (await requireInterno(request)) ?? (await requireArea(request, "managed"))
  if (denied) return denied
  if (!hasDatabase()) return json({ error: "no-database" }, 503)
  const site = request.nextUrl.searchParams.get("sitio") ?? ""
  if (!ID.test(site)) return json({ error: "bad-input" }, 400)
  const e = await edgeRouterOf(site)
  const row = e && e.n !== null ? ((await getPool().query(`select data from managed_sites where id = $1`, [site])).rows[0] as { data: unknown } | undefined) : undefined
  const data = row ? decodeManagedSite(row.data) : null
  return json({
    ok: true,
    router: e ? { id: e.router.id, name: e.router.name, lastSeenAt: e.router.lastSeenAt, online: isOnline(e.router.lastSeenAt, e.router.pollScript), n: e.n } : null,
    // The edge router's access part (no secret in it): pasted after the tunnel script and again when a LAN changes.
    access: data && e?.n != null ? accessScript(data, e.n) : "",
  })
}

/**
 * POST /api/interno/administradas/router { sitio }: admins only. Creates the site's edge router in WispDavor (no PPPoE,
 * no hotspot, no automatic changes, reports every 5 minutes) and its place in the tunnel, and answers both scripts once
 * (the agent's carries the router's key: only its hash is kept).
 */
export async function POST(request: NextRequest) {
  const denied = (await requireInterno(request)) ?? (await requireArea(request, "managed"))
  if (denied) return denied
  if (!hasDatabase()) return json({ error: "no-database" }, 503)
  const b = (await request.json().catch(() => null)) as Record<string, unknown> | null
  if (!b || typeof b.sitio !== "string" || !ID.test(b.sitio)) return json({ error: "bad-input" }, 400)
  // "Buscar equipos" (admins and Oficina): the next report lists what the router sees on the LAN.
  if (b.action === "discover") {
    const e = await edgeRouterOf(b.sitio)
    if (!e) return json({ error: "no-router" }, 404)
    await queueAction(e.router.id, { kind: "discover", user: "lan", arg1: "", arg2: "", arg3: "", arg4: "" }, { by: await editorOf(request) })
    return json({ ok: true })
  }
  if (!(await canChangeRouters(request))) return json({ error: "admin-only" }, 403)
  const row = (await getPool().query(`select data from managed_sites where id = $1 and deleted_at is null`, [b.sitio])).rows[0] as { data: unknown } | undefined
  const site = row ? decodeManagedSite(row.data) : null
  if (!site) return json({ error: "not-found" }, 404)
  if (await edgeRouterOf(b.sitio)) return json({ error: "exists" }, 409)
  try {
    const { router, key } = await createRouter({ siteId: "", managedSiteId: b.sitio, name: `${managedLabel(site)} (borde)`.slice(0, 60), pppoe: false, hotspot: false, pollMinutes: 5 }, await editorOf(request))
    const peer = await addPeer(router.id, await editorOf(request))
    return json({
      ok: true,
      routerId: router.id,
      n: typeof peer === "object" ? peer.n : null,
      agent: agentScript({ url: agentUrl(request), routerId: router.id, key, pollMinutes: 5, managed: true }),
      tunnel: typeof peer === "object" ? peer.script : "",
      tunnelProblem: typeof peer === "object" ? "" : peer,
    })
  } catch {
    return json({ error: "server" }, 500)
  }
}
