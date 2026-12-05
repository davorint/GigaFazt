import type { NextRequest } from "next/server"
import { hasDatabase } from "@/lib/db/client"
import { canChangeRouters, editorOf, json, requireArea, requireInterno } from "@/lib/internal-api"
import { addStaffPeer, listPeers, revokeStaffPeer } from "@/lib/managed/peers-server"
import { getTunnel } from "@/lib/wispdavor/tunnel-server"

const ID = /^[\w-]{6,64}$/

async function guard(request: NextRequest) {
  const denied = (await requireInterno(request)) ?? (await requireArea(request, "managed"))
  if (denied) return denied
  if (!(await canChangeRouters(request))) return json({ error: "admin-only" }, 403)
  if (!hasDatabase()) return json({ error: "no-database" }, 503)
  return null
}

/** GET /api/interno/administradas/vpn: the admins' VPN devices and what a device's config needs from the server (admins only). */
export async function GET(request: NextRequest) {
  const denied = await guard(request)
  if (denied) return denied
  const t = await getTunnel()
  return json({ ok: true, peers: await listPeers(), server: { host: t.host, publicKey: t.publicKey, port: t.port, kind: t.server } })
}

/**
 * POST /api/interno/administradas/vpn { action: "add", name, publicKey } | { action: "revoke", id }: admins only. The
 * private key is made in the admin's browser and never sent; after a change the server script (WispDavor → Túnel) is
 * pasted again on the server.
 */
export async function POST(request: NextRequest) {
  const denied = await guard(request)
  if (denied) return denied
  const b = (await request.json().catch(() => null)) as Record<string, unknown> | null
  if (!b) return json({ error: "bad-input" }, 400)
  if (b.action === "add") {
    const name = typeof b.name === "string" ? b.name.trim().slice(0, 60) : ""
    if (!name || typeof b.publicKey !== "string") return json({ error: "bad-input" }, 400)
    const by = await editorOf(request)
    const r = await addStaffPeer(name, by, b.publicKey, by)
    return typeof r === "string" ? json({ error: r }, r === "full" ? 409 : 400) : json({ ok: true, peer: r })
  }
  if (b.action === "revoke" && typeof b.id === "string" && ID.test(b.id)) return json({ ok: true, revoked: await revokeStaffPeer(b.id) })
  return json({ error: "bad-input" }, 400)
}
