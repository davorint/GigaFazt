import type { NextRequest } from "next/server"
import { hasDatabase } from "@/lib/db/client"
import { accessOf, editorOf, json, requireInterno } from "@/lib/internal-api"
import { checkById, checksFor, ROLES, type Role } from "@/lib/pruebas/catalog"
import { evidence, resultsOf, run, saveResult, type Evidence } from "@/lib/pruebas/server"
import { isVerdict } from "@/lib/pruebas/verdicts"
import { listRouters } from "@/lib/wispdavor/routers-server"

/**
 * Pruebas en equipo (2026-12-02), admins only.
 * GET ?equipo=<router id>|olt&rol=<role>: the routers, that device's results (newest first) and the server's evidence
 * for its automatic checks.
 * POST { action: "save", equipo, rol, prueba, veredicto, salida, nota } | { action: "run", equipo, rol, prueba }.
 */
async function admin(request: NextRequest) {
  const denied = await requireInterno(request)
  if (denied) return denied
  const a = await accessOf(request)
  if (!a?.admin) return json({ error: "forbidden" }, 403)
  if (!hasDatabase()) return json({ error: "no-database" }, 503)
  return null
}

const roleOf = (v: unknown): Role | null => (typeof v === "string" && (ROLES as string[]).includes(v) ? (v as Role) : null)

export async function GET(request: NextRequest) {
  const stop = await admin(request)
  if (stop) return stop
  const q = request.nextUrl.searchParams
  const device = (q.get("equipo") ?? "").slice(0, 80)
  const role = roleOf(q.get("rol"))
  try {
    // served = tied to a deployment with clients: only tested as a building router (read-only checks).
    const routers = (await listRouters()).map((r) => ({ id: r.id, name: r.name, lastSeenAt: r.lastSeenAt, served: !!r.siteId }))
    if (!device) return json({ ok: true, routers })
    const routerId = device === "olt" ? null : device
    if (routerId && !routers.some((r) => r.id === routerId)) return json({ error: "not-found" }, 404)
    const results = await resultsOf(routerId)
    const seen: Record<string, Evidence> = {}
    if (routerId && role && role !== "olt") for (const c of checksFor(role).filter((x) => x.how === "auto")) seen[c.id] = await evidence(routerId, c.id)
    // The round trip is "run" but judged by what the agent did since.
    if (routerId && role && role !== "olt" && checksFor(role).some((c) => c.id === "action-roundtrip")) seen["action-roundtrip"] = await evidence(routerId, "action-roundtrip")
    return json({ ok: true, routers, results, evidence: seen })
  } catch (e) {
    return json({ error: "server", detail: e instanceof Error ? e.message.slice(0, 160) : "error" }, 500)
  }
}

export async function POST(request: NextRequest) {
  const stop = await admin(request)
  if (stop) return stop
  const b = (await request.json().catch(() => null)) as Record<string, unknown> | null
  if (!b || typeof b !== "object") return json({ error: "bad-json" }, 400)
  const role = roleOf(b.rol)
  const check = checkById(String(b.prueba ?? ""))
  const device = String(b.equipo ?? "").slice(0, 80)
  if (!role || !check || !device) return json({ error: "bad-input" }, 400)
  // A check the device's role doesn't have (a write check on a router serving clients) is refused.
  if (!checksFor(role).some((c) => c.id === check.id)) return json({ error: "not-for-role" }, 400)
  const routerId = role === "olt" ? null : device
  if (routerId) {
    const router = (await listRouters()).find((r) => r.id === routerId)
    if (!router) return json({ error: "not-found" }, 404)
    // A router serving a deployment is never tested as a lab router or the CHR (their checks change things).
    if (router.siteId && role !== "edificio") return json({ error: "served-router" }, 400)
  }
  const by = await editorOf(request)
  try {
    if (b.action === "run") {
      if (!routerId || check.how !== "run") return json({ error: "not-runnable" }, 400)
      return json({ ok: true, result: await run(routerId, role, check.id, by) })
    }
    if (b.action === "save") {
      if (!isVerdict(b.veredicto)) return json({ error: "bad-verdict" }, 400)
      const output = typeof b.salida === "string" ? b.salida : ""
      const note = typeof b.nota === "string" ? b.nota : ""
      return json({ ok: true, result: await saveResult({ routerId, role, checkId: check.id, verdict: b.veredicto, output, note }, by) })
    }
    return json({ error: "bad-action" }, 400)
  } catch (e) {
    return json({ error: "server", detail: e instanceof Error ? e.message.slice(0, 160) : "error" }, 500)
  }
}
