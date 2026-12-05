import type { NextRequest } from "next/server"
import { hasDatabase } from "@/lib/db/client"
import { canChangeRouters, json, requireArea, requireInterno } from "@/lib/internal-api"
import { INTERNAL_HEADERS } from "@/lib/internal-pages"
import { readManagedFile } from "@/lib/managed/files-server"

const ID = /^[\w-]{6,64}$/

/**
 * GET /api/interno/administradas/archivos/<id>: a change-log file, downloaded (never shown inline), admins only:
 * configuration exports can carry passwords in clear. Never cached.
 */
export async function GET(request: NextRequest, { params }: RouteContext<"/api/interno/administradas/archivos/[id]">) {
  const denied = (await requireInterno(request)) ?? (await requireArea(request, "managed"))
  if (denied) return denied
  if (!(await canChangeRouters(request))) return json({ error: "admin-only" }, 403)
  if (!hasDatabase()) return json({ error: "no-database" }, 503)
  const { id } = await params
  if (!ID.test(id)) return json({ error: "not-found" }, 404)
  try {
    const f = await readManagedFile(id)
    if (!f) return json({ error: "not-found" }, 404)
    const ascii = f.name.replace(/[^\x20-\x7e]/g, "_").replace(/"/g, "")
    return new Response(f.body, {
      headers: {
        ...INTERNAL_HEADERS,
        "Cache-Control": "no-store",
        "Content-Type": f.mime === "text/plain" ? "text/plain; charset=utf-8" : f.mime,
        "Content-Length": String(f.size),
        "Content-Disposition": `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(f.name)}`,
        "X-Content-Type-Options": "nosniff",
      },
    })
  } catch {
    return json({ error: "server" }, 500)
  }
}
