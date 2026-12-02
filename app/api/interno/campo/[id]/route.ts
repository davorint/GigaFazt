import type { NextRequest } from "next/server"
import { hasDatabase } from "@/lib/db/client"
import { readFieldFile, removeFieldFile } from "@/lib/field/storage"
import { json, requireInterno, technicianOf } from "@/lib/internal-api"
import { photoOfJobOf } from "@/lib/installs/server"
import { INTERNAL_HEADERS } from "@/lib/internal-pages"

const ID = /^[\w-]{6,64}$/

/**
 * GET /api/interno/campo/<id>: a field photo or signature (phase 5), shown in the browser (?descargar=1 saves it instead).
 * DELETE /api/interno/campo/<id>: takes it out (marked deleted in the table, not erased); never a reading's photo (403).
 * Signed in only; never cached.
 */
export async function GET(request: NextRequest, { params }: RouteContext<"/api/interno/campo/[id]">) {
  const denied = await requireInterno(request)
  if (denied) return denied
  if (!hasDatabase()) return json({ error: "no-database" }, 503)
  const { id } = await params
  if (!ID.test(id)) return json({ error: "not-found" }, 404)
  try {
    // A técnico sees only the meter photos of their own jobs (review 2026-12-01), not other field files.
    const tech = await technicianOf(request)
    if (tech !== null && !(await photoOfJobOf(id, tech))) return json({ error: "not-found" }, 404)
    const f = await readFieldFile(id)
    if (!f) return json({ error: "not-found" }, 404)
    const how = request.nextUrl.searchParams.get("descargar") ? "attachment" : "inline"
    const ascii = f.name.replace(/[^\x20-\x7e]/g, "_").replace(/"/g, "")
    return new Response(f.body, {
      headers: {
        ...INTERNAL_HEADERS,
        "Content-Type": f.mime,
        "Content-Length": String(f.size),
        "Content-Disposition": `${how}; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(f.name)}`,
        "X-Content-Type-Options": "nosniff",
      },
    })
  } catch (e) {
    return json({ error: "server", detail: e instanceof Error ? e.message.slice(0, 160) : "error" }, 500)
  }
}

export async function DELETE(request: NextRequest, { params }: RouteContext<"/api/interno/campo/[id]">) {
  const denied = await requireInterno(request)
  if (denied) return denied
  if (!hasDatabase()) return json({ error: "no-database" }, 503)
  const { id } = await params
  if (!ID.test(id)) return json({ error: "not-found" }, 404)
  try {
    // A light reading's photo (Instalaciones) is evidence: it stays.
    if (!(await removeFieldFile(id))) return json({ error: "evidence" }, 403)
    return json({ ok: true })
  } catch (e) {
    return json({ error: "server", detail: e instanceof Error ? e.message.slice(0, 160) : "error" }, 500)
  }
}
