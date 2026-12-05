import type { NextRequest } from "next/server"
import { hasDatabase } from "@/lib/db/client"
import { credKeySet } from "@/lib/crypto/seal-server"
import { canChangeRouters, editorOf, json, requireArea, requireInterno } from "@/lib/internal-api"
import { checkSecret } from "@/lib/managed/secrets"
import { addSecret, listSlots, replaceSecret, retireSecrets } from "@/lib/managed/secrets-server"

const ID = /^[\w-]{6,64}$/

/** GET /api/interno/administradas/secretos?sitio=<id>: which logins a managed network has, never their values (admins + Oficina). */
export async function GET(request: NextRequest) {
  const denied = (await requireInterno(request)) ?? (await requireArea(request, "managed"))
  if (denied) return denied
  if (!hasDatabase()) return json({ error: "no-database" }, 503)
  const site = request.nextUrl.searchParams.get("sitio") ?? ""
  if (!ID.test(site)) return json({ error: "bad-input" }, 400)
  try {
    return json({ ok: true, slots: await listSlots(site), canReveal: await canChangeRouters(request), keySet: credKeySet() })
  } catch {
    return json({ error: "server" }, 500)
  }
}

/**
 * POST /api/interno/administradas/secretos { action: "add" | "replace" | "retire", sitio, id?, slotId, label, user,
 * pass, extra, reason }: admins only (owner, 2026-12-05). Nothing is ever deleted: replacing keeps the old version.
 */
export async function POST(request: NextRequest) {
  const denied = (await requireInterno(request)) ?? (await requireArea(request, "managed"))
  if (denied) return denied
  if (!hasDatabase()) return json({ error: "no-database" }, 503)
  const b = (await request.json().catch(() => null)) as Record<string, unknown> | null
  if (!b || typeof b.sitio !== "string" || !ID.test(b.sitio)) return json({ error: "bad-input" }, 400)
  const site = b.sitio
  // A device, carrier or Wi-Fi removed from the sheet retires its logins: Oficina may remove those, so this one is open to it.
  if (b.action === "retire") {
    if (typeof b.slotId === "string" && ID.test(b.slotId) && b.id === undefined) return json({ ok: true, retired: await retireSecrets(site, { slotId: b.slotId }) })
    if (!(await canChangeRouters(request))) return json({ error: "admin-only" }, 403)
    if (typeof b.id !== "string" || !ID.test(b.id)) return json({ error: "bad-input" }, 400)
    return json({ ok: true, retired: await retireSecrets(site, { id: b.id }) })
  }
  if (!(await canChangeRouters(request))) return json({ error: "admin-only" }, 403)
  if (!credKeySet()) return json({ error: "no-key" }, 503)
  const input = checkSecret(b)
  if (input === "bad-input") return json({ error: "bad-input" }, 400)
  const by = await editorOf(request)
  try {
    if (b.action === "add") return json({ ok: true, slot: await addSecret(site, input, by) })
    if (b.action === "replace") {
      if (typeof b.id !== "string" || !ID.test(b.id)) return json({ error: "bad-input" }, 400)
      const r = await replaceSecret(site, b.id, input, by)
      return r === "not-found" ? json({ error: "not-found" }, 404) : json({ ok: true, slot: r })
    }
    return json({ error: "bad-input" }, 400)
  } catch {
    // Never echo the error: it could carry what was being sealed.
    return json({ error: "server" }, 500)
  }
}
