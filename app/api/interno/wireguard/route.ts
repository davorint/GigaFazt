import type { NextRequest } from "next/server"
import { hasDatabase } from "@/lib/db/client"
import { json, requireInterno } from "@/lib/internal-api"
import { getSaver } from "@/lib/interno/saver-server"
import { rangeOf } from "@/lib/wispdavor/hardware"
import { wireguardView } from "@/lib/wispdavor/hardware-server"

const ID = /^[\w-]{1,64}$/

/**
 * Equipos de Telecom → WireGuard. GET ?router=<id>&rango=24h|7d|30d|6m: the routers, and for the chosen one (else the
 * first) its hardware and carrier interfaces over the range plus its place in the tunnel. Signed in only; read only
 * (credentials and live readings go through /api/interno/routers/rest).
 */
export async function GET(request: NextRequest) {
  const denied = await requireInterno(request)
  if (denied) return denied
  if (!hasDatabase()) return json({ error: "no-database" }, 503)
  const q = request.nextUrl.searchParams
  const router = q.get("router") ?? ""
  const range = rangeOf(q.get("rango") ?? "24h")
  if ((router && !ID.test(router)) || !range) return json({ error: "bad-request" }, 400)
  // `saver`: automatic sync is off, so the page doesn't refresh by itself.
  const [view, saver] = await Promise.all([wireguardView(router, range), getSaver()])
  return json({ ok: true, ...view, saver: saver.on })
}
