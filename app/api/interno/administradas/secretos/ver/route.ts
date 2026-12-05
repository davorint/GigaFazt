import type { NextRequest } from "next/server"
import { hasDatabase } from "@/lib/db/client"
import { canChangeRouters, editorOf, json, requireArea, requireInterno } from "@/lib/internal-api"
import { revealSecret } from "@/lib/managed/secrets-server"
import { clientIp, ipHash } from "@/lib/reports/limits"

const ID = /^[\w-]{6,64}$/

/**
 * POST /api/interno/administradas/secretos/ver { sitio, id }: one login in clear, for admins only (owner, 2026-12-05:
 * "readable on screen after pressing a show password button"). Each reveal is logged (who, when, from where: hashed).
 */
export async function POST(request: NextRequest) {
  const denied = (await requireInterno(request)) ?? (await requireArea(request, "managed"))
  if (denied) return denied
  if (!(await canChangeRouters(request))) return json({ error: "admin-only" }, 403)
  if (!hasDatabase()) return json({ error: "no-database" }, 503)
  const b = (await request.json().catch(() => null)) as Record<string, unknown> | null
  if (!b || typeof b.sitio !== "string" || !ID.test(b.sitio) || typeof b.id !== "string" || !ID.test(b.id)) return json({ error: "bad-input" }, 400)
  try {
    const s = await revealSecret(b.sitio, b.id, await editorOf(request), ipHash(clientIp(request.headers)))
    const res = s ? json({ ok: true, ...s }) : json({ error: "not-found" }, 404)
    res.headers.set("cache-control", "no-store")
    return res
  } catch {
    return json({ error: "server" }, 500)
  }
}
