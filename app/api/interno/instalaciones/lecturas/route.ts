import type { NextRequest } from "next/server"
import { hasDatabase } from "@/lib/db/client"
import { getLimits, jobById, listReadings, readingCounts, setLimits } from "@/lib/installs/server"
import { assignedTo } from "@/lib/installs/model"
import { decodeLimits } from "@/lib/installs/reading"
import { canChangeRouters, editorOf, json, requireArea, requireInterno, technicianOf } from "@/lib/internal-api"

const ID = /^[\w-]{6,64}$/

/**
 * GET /api/interno/instalaciones/lecturas?instalacion=<id> | ?sitio=<id>: the readings (corrections included) and the
 * limits; ?sitio=<id>&resumen=1: readings per element only (Despliegues); ?limites=1: the limits only. Signed in only.
 * POST { min, max, tolerance }: the limits (admins, or the shared password while no account exists).
 */
export async function GET(request: NextRequest) {
  const denied = (await requireInterno(request)) ?? (await requireArea(request, "installs"))
  if (denied) return denied
  if (!hasDatabase()) return json({ error: "no-database" }, 503)
  const q = request.nextUrl.searchParams
  if (q.get("limites")) {
    try {
      return json({ limits: await getLimits() })
    } catch (e) {
      return json({ error: "server", detail: e instanceof Error ? e.message.slice(0, 160) : "error" }, 500)
    }
  }
  const installationId = q.get("instalacion") ?? ""
  const siteId = q.get("sitio") ?? ""
  if (!ID.test(installationId) && !ID.test(siteId)) return json({ error: "bad-request" }, 400)
  try {
    // A técnico reads only the jobs assigned to them, not a whole building (review 2026-12-01).
    const tech = await technicianOf(request)
    if (tech !== null) {
      const job = ID.test(installationId) ? await jobById(installationId) : null
      if (!job || !assignedTo(job, tech)) return json({ error: "forbidden" }, 403)
    }
    if (siteId && q.get("resumen")) return json({ counts: await readingCounts(siteId) })
    const readings = await listReadings(ID.test(installationId) ? { installationId } : { siteId })
    return json({ readings, limits: await getLimits() })
  } catch (e) {
    return json({ error: "server", detail: e instanceof Error ? e.message.slice(0, 160) : "error" }, 500)
  }
}

export async function POST(request: NextRequest) {
  const denied = await requireInterno(request)
  if (denied) return denied
  if (!(await canChangeRouters(request))) return json({ error: "admins" }, 403)
  if (!hasDatabase()) return json({ error: "no-database" }, 503)
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null
  // All three numbers, in range, or nothing is saved: a broken request used to put the defaults back (review 2026-12-01).
  const l = decodeLimits(body)
  if (!body || typeof body !== "object" || body.min !== l.min || body.max !== l.max || body.tolerance !== l.tolerance) return json({ error: "bad-limits" }, 400)
  try {
    return json({ limits: await setLimits(l, await editorOf(request)) })
  } catch (e) {
    return json({ error: "server", detail: e instanceof Error ? e.message.slice(0, 160) : "error" }, 500)
  }
}
