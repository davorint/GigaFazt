import type { NextRequest } from "next/server"
import { hasDatabase } from "@/lib/db/client"
import { accessOf, editorOf, json, requireInterno } from "@/lib/internal-api"
import { decodeInput } from "@/lib/incidents/model"
import { createIncident, listIncidents, markCredited, removeIncident, updateIncident } from "@/lib/incidents/server"
import { listRouters } from "@/lib/wispdavor/routers-server"

/**
 * Incidentes (2026-12-05). GET: every incident of the last 400 days (open and planned ones too) and the routers' names.
 * POST { action: "create", ...fields } | { action: "update", id, ...fields } | { action: "remove", id } (admins and
 * Oficina) | { action: "credited", id, count } (admins: the Ajustes were saved from their phone). Cobranza reads only.
 */
export async function GET(request: NextRequest) {
  const denied = await requireInterno(request)
  if (denied) return denied
  if (!hasDatabase()) return json({ error: "no-database" }, 503)
  try {
    const [incidents, routers] = await Promise.all([listIncidents(), listRouters()])
    return json({ ok: true, incidents, routers: routers.map((r) => ({ id: r.id, name: r.name, siteId: r.siteId })) })
  } catch (e) {
    return json({ error: "server", detail: e instanceof Error ? e.message.slice(0, 160) : "error" }, 500)
  }
}

export async function POST(request: NextRequest) {
  const denied = await requireInterno(request)
  if (denied) return denied
  if (!hasDatabase()) return json({ error: "no-database" }, 503)
  const a = await accessOf(request)
  if (!a || (!a.admin && a.role !== "oficina")) return json({ error: "forbidden" }, 403)
  const b = (await request.json().catch(() => null)) as Record<string, unknown> | null
  if (!b || typeof b !== "object" || Array.isArray(b)) return json({ error: "bad-json" }, 400)
  const by = await editorOf(request)
  const id = typeof b.id === "string" ? b.id : ""
  try {
    if (b.action === "credited") {
      if (!a.admin) return json({ error: "admin-only" }, 403)
      const n = typeof b.count === "number" && Number.isInteger(b.count) && b.count > 0 && b.count <= 5000 ? b.count : 0
      if (!n) return json({ error: "bad-input" }, 400)
      const i = await markCredited(id, n, by)
      return i ? json({ ok: true, incident: i }) : json({ error: "not-found" }, 404)
    }
    if (b.action === "remove") {
      const r = await removeIncident(id)
      return r === "ok" ? json({ ok: true }) : json({ error: r }, r === "not-found" ? 404 : 409)
    }
    const { action: _action, id: _id, ...fields } = b
    void _action
    void _id
    const input = decodeInput(fields)
    if (!input) return json({ error: "bad-input" }, 400)
    if (b.action === "create") {
      if (!input.siteId || !input.startedAt) return json({ error: "bad-input" }, 400)
      return json({ ok: true, incident: await createIncident(input, by) })
    }
    if (b.action === "update") {
      const r = await updateIncident(id, input, by)
      if (r === null) return json({ error: "not-found" }, 404)
      if (r === "detected") return json({ error: "detected" }, 409)
      return json({ ok: true, incident: r })
    }
    return json({ error: "bad-action" }, 400)
  } catch (e) {
    if (e instanceof Error && e.message === "bad-input") return json({ error: "bad-input" }, 400)
    return json({ error: "server", detail: e instanceof Error ? e.message.slice(0, 160) : "error" }, 500)
  }
}
