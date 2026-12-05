import type { NextRequest } from "next/server"
import { hasDatabase } from "@/lib/db/client"
import { cleanName } from "@/lib/contracts/files"
import { editorOf, json, requireArea, requireInterno } from "@/lib/internal-api"
import { MAX_BYTES, sniffManagedMime } from "@/lib/managed/files"
import { saveManagedFile } from "@/lib/managed/files-server"
import { newId } from "@/lib/survey/id"

const ID = /^[\w-]{6,64}$/

/**
 * POST /api/interno/administradas/archivos (multipart: sitio, cambio, archivo): a file for a managed network's change
 * log (admins and Oficina). Answers its listing entry, which the phone adds to the change. Type read from the bytes.
 */
export async function POST(request: NextRequest) {
  const denied = (await requireInterno(request)) ?? (await requireArea(request, "managed"))
  if (denied) return denied
  if (!hasDatabase()) return json({ error: "no-database" }, 503)
  if (Number(request.headers.get("content-length") ?? 0) > MAX_BYTES + 64 * 1024) return json({ error: "too-big" }, 413)
  let form: FormData
  try {
    form = await request.formData()
  } catch {
    return json({ error: "bad-form" }, 400)
  }
  const site = String(form.get("sitio") ?? "")
  const change = String(form.get("cambio") ?? "")
  const file = form.get("archivo")
  if (!ID.test(site) || !ID.test(change) || !(file instanceof File)) return json({ error: "bad-form" }, 400)
  if (file.size > MAX_BYTES) return json({ error: "too-big" }, 413)
  if (file.size === 0) return json({ error: "empty" }, 400)
  const bytes = Buffer.from(await file.arrayBuffer())
  const mime = sniffManagedMime(bytes)
  if (!mime) return json({ error: "bad-type" }, 415)
  const id = newId()
  const name = cleanName(file.name)
  const by = await editorOf(request)
  try {
    const at = await saveManagedFile({ id, siteId: site, changeId: change, name, mime, bytes, by })
    return json({ ok: true, file: { id, name, size: bytes.length, mime, at: at.toISOString(), by } })
  } catch {
    return json({ error: "server" }, 500)
  }
}
