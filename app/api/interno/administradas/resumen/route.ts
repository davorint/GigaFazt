import type { NextRequest } from "next/server"
import { hasDatabase } from "@/lib/db/client"
import { json, requireArea, requireInterno } from "@/lib/internal-api"
import { managedSummary } from "@/lib/managed/monitor-server"

/** GET /api/interno/administradas/resumen: each managed site's edge router and devices without reply, for the list (admins + Oficina). */
export async function GET(request: NextRequest) {
  const denied = (await requireInterno(request)) ?? (await requireArea(request, "managed"))
  if (denied) return denied
  if (!hasDatabase()) return json({ error: "no-database" }, 503)
  try {
    return json({ ok: true, sites: await managedSummary() })
  } catch {
    return json({ error: "server" }, 500)
  }
}
