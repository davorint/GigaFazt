import type { NextRequest } from "next/server"
import { cleanName, sniffMime } from "@/lib/contracts/files"
import { hasDatabase } from "@/lib/db/client"
import { MAX_FIELD_BYTES } from "@/lib/field/model"
import { saveFieldFile } from "@/lib/field/storage"
import { WAVELENGTHS } from "@/lib/installs/reading"
import { addReading, BadReading, jobById, lightToClient, replacesOk } from "@/lib/installs/server"
import { assignedTo } from "@/lib/installs/model"
import { editorOf, json, requireArea, requireInterno, technicianOf, whoIs } from "@/lib/internal-api"
import { newId } from "@/lib/survey/id"

const ID = /^[\w-]{6,64}$/
const IMAGES = ["image/jpeg", "image/png", "image/webp"]
const num = (v: FormDataEntryValue | null, lo: number, hi: number) => {
  if (v === null || v === "") return null
  const n = Number(v)
  return Number.isFinite(n) && n >= lo && n <= hi ? n : undefined
}

/**
 * POST /api/interno/instalaciones/lectura (multipart): one light reading of an installation with its meter photo
 * (owner, 2026-11-28: evidence, record, the installer accountable). Fields: `id` (made on the phone, so a resend from
 * the outbox is kept once), `instalacion`, `sitio`, `elemento`, `salida`, `en` (salida | extremo), `dbm`, `onda`
 * (nm), `medido` (the phone's ISO time), `lat`/`lng`, `reemplaza` (the reading it corrects) + `motivo`, `omitido`
 * ("1": not measured, `motivo` required, no photo) and `foto` (required otherwise; images only, ≤ 4 MB).
 * There is no route to change or remove a reading.
 */
export async function POST(request: NextRequest) {
  const denied = (await requireInterno(request)) ?? (await requireArea(request, "installs"))
  if (denied) return denied
  if (!hasDatabase()) return json({ error: "no-database" }, 503)
  if (Number(request.headers.get("content-length") ?? 0) > MAX_FIELD_BYTES + 64 * 1024) return json({ error: "too-big" }, 413)
  let form: FormData
  try {
    form = await request.formData()
  } catch {
    return json({ error: "bad-form" }, 400)
  }
  const g = (k: string) => String(form.get(k) ?? "").trim()
  const id = g("id")
  const installationId = g("instalacion")
  const siteId = g("sitio")
  const nodeId = g("elemento")
  const output = num(form.get("salida"), 1, 64)
  const at = g("en") === "extremo" ? "extremo" : "salida"
  const omitted = g("omitido") === "1"
  const reason = g("motivo").slice(0, 500)
  const replacesId = g("reemplaza")
  const dbm = omitted ? null : num(form.get("dbm"), -50, 10)
  const wavelength = num(form.get("onda"), 1000, 2000) ?? 1490
  const measured = g("medido")
  const lat = num(form.get("lat"), -90, 90)
  const lng = num(form.get("lng"), -180, 180)
  const photo = form.get("foto")
  if (![id, installationId, siteId, nodeId].every((x) => ID.test(x)) || !output || (replacesId && !ID.test(replacesId))) return json({ error: "bad-form" }, 400)
  if (!(WAVELENGTHS as readonly number[]).includes(wavelength) || lat === undefined || lng === undefined) return json({ error: "bad-form" }, 400)
  if (omitted ? !reason : dbm === null || dbm === undefined) return json({ error: omitted ? "reason" : "dbm" }, 400)
  if (replacesId && !reason) return json({ error: "reason" }, 400)
  // The phone's clock: kept as said unless it's in the future or absurd (the server's time is kept beside it).
  const t = Date.parse(measured)
  const measuredAt = Number.isFinite(t) && t <= Date.now() + 5 * 60_000 && t > Date.now() - 400 * 86_400_000 ? new Date(t).toISOString() : new Date().toISOString()
  // The job decides the building (the expected light comes from its tree), not what the phone says; a técnico posts only
  // to the jobs assigned to them (review 2026-12-01). Checked before the photo is kept.
  const job = await jobById(installationId).catch(() => null)
  if (!job) return json({ error: "no-job" }, 400)
  const tech = await technicianOf(request)
  if (tech !== null && !assignedTo(job, tech)) return json({ error: "forbidden" }, 403)
  // Checked before the photo is kept, so a refused correction leaves nothing behind.
  if (replacesId && !(await replacesOk({ replacesId, installationId, nodeId, output, at }).catch(() => false))) return json({ error: "replaces" }, 400)
  let photoId = ""
  if (!omitted) {
    if (!(photo instanceof File) || photo.size === 0) return json({ error: "photo" }, 400)
    if (photo.size > MAX_FIELD_BYTES) return json({ error: "too-big" }, 413)
    const bytes = Buffer.from(await photo.arrayBuffer())
    const mime = sniffMime(bytes)
    if (!mime || !IMAGES.includes(mime)) return json({ error: "bad-type" }, 415)
    photoId = newId()
    try {
      await saveFieldFile({ id: photoId, ref: { kind: "lectura", id }, kind: "foto", name: cleanName(photo.name) || `lectura.${mime.split("/")[1]}`, mime, bytes, by: await editorOf(request) })
    } catch (e) {
      return json({ error: "server", detail: e instanceof Error ? e.message.slice(0, 160) : "error" }, 500)
    }
  }
  try {
    const who = await whoIs(request)
    const { reading, duplicate } = await addReading({
      id,
      installationId,
      siteId: job.siteId,
      nodeId,
      output,
      at,
      dbm: dbm ?? null,
      wavelength,
      reason,
      replacesId,
      photoId,
      measuredAt,
      lat: lat !== null && lng !== null ? lat : null,
      lng: lat !== null && lng !== null ? lng : null,
      member: await editorOf(request),
      memberId: who?.member?.id ?? "",
    })
    // A new apartment's drop end: the client's light in Clientes too (never fails the reading).
    const light = duplicate ? false : await lightToClient(reading).catch(() => false)
    return json({ ok: true, reading, duplicate, light })
  } catch (e) {
    if (e instanceof BadReading) return json({ error: e.message }, 400)
    return json({ error: "server", detail: e instanceof Error ? e.message.slice(0, 160) : "error" }, 500)
  }
}
