import type { NextRequest } from "next/server"
import { getPool, hasDatabase } from "@/lib/db/client"
import { abortUpload, completeUpload, createUpload, deleteObject, MAX_VIDEO_BYTES, PART_BYTES, r2On, signParts, viewUrl } from "@/lib/installs/r2"
import { canChangeRouters, editorOf, json, requireArea, requireInterno, technicianOf, whoIs } from "@/lib/internal-api"
import { jobsOf } from "@/lib/installs/server"
import { newId } from "@/lib/survey/id"

const ID = /^[\w-]{6,64}$/
const DAY = /^\d{4}-\d{2}-\d{2}$/
const fail = (e: unknown) => json({ error: "server", detail: e instanceof Error ? e.message.slice(0, 160) : "error" }, 500)

type Row = { id: string; member: string; member_id: string; day: string; installation_ids: string[]; r2_key: string; upload_id: string; name: string; mime: string; size: string | number; status: string; created_at: Date; deleted_at: Date | null; deleted_by: string }
const shape = (r: Row) => ({ id: r.id, member: r.member, day: r.day, installationIds: r.installation_ids, name: r.name, mime: r.mime, size: Number(r.size), status: r.status, createdAt: r.created_at.toISOString(), deletedAt: r.deleted_at ? r.deleted_at.toISOString() : "", deletedBy: r.deleted_by })
const byId = async (id: string) => (await getPool().query<Row>(`select id, member, member_id, to_char(day, 'YYYY-MM-DD') as day, installation_ids, r2_key, upload_id, name, mime, size, status, created_at, deleted_at, deleted_by from install_videos where id = $1`, [id])).rows[0]

/** The técnico's account id when this session is a técnico (they see and handle their own videos only), else null. */
async function techId(request: NextRequest): Promise<string | null> {
  if ((await technicianOf(request)) === null) return null
  return (await whoIs(request))?.member?.id ?? ""
}
const mayUse = async (request: NextRequest, v: Row) => {
  const me = await techId(request)
  return me === null || v.member_id === me
}

async function guard(request: NextRequest, listing = false) {
  const denied = (await requireInterno(request)) ?? (await requireArea(request, "installs"))
  if (denied) return denied
  if (!hasDatabase()) return json({ error: "no-database" }, 503)
  // The day's list is a normal answer while R2 isn't set up (the page shows why; no failed request in the console).
  if (!r2On()) return listing ? json({ on: false, videos: [] }) : json({ error: "r2-off", on: false }, 503)
  return null
}

/**
 * GET /api/interno/instalaciones/video?dia=YYYY-MM-DD: that day's body-cam videos (deleted ones listed with who);
 * ?ver=<id>[&descargar=1]: a one-hour link to watch or save it. While R2 isn't set up: the list answers { on: false,
 * videos: [] }, a link 503 r2-off.
 */
export async function GET(request: NextRequest) {
  const denied = await guard(request, !request.nextUrl.searchParams.get("ver"))
  if (denied) return denied
  const q = request.nextUrl.searchParams
  try {
    const see = q.get("ver") ?? ""
    if (see) {
      const v = ID.test(see) ? await byId(see) : undefined
      if (!v || v.deleted_at || v.status !== "listo" || !(await mayUse(request, v))) return json({ error: "not-found" }, 404)
      return json({ url: await viewUrl(v.r2_key, v.name, !!q.get("descargar")) })
    }
    const day = q.get("dia") ?? ""
    if (!DAY.test(day)) return json({ error: "bad-request" }, 400)
    const rows = (await getPool().query<Row>(`select id, member, member_id, to_char(day, 'YYYY-MM-DD') as day, installation_ids, r2_key, upload_id, name, mime, size, status, created_at, deleted_at, deleted_by from install_videos where day = $1 and (status = 'listo' or deleted_at is not null) order by created_at`, [day])).rows
    // A técnico lists their own videos only (review 2026-12-01).
    const me = await techId(request)
    return json({ on: true, videos: rows.filter((r) => me === null || r.member_id === me).map(shape), partBytes: PART_BYTES })
  } catch (e) {
    return fail(e)
  }
}

/**
 * POST { accion }: the upload, phone → R2 by parts.
 * - crear { nombre, tipo, tamano, dia, instalaciones }: starts it → { id, partBytes }.
 * - firmar { id, partes: [n] }: one-hour PUT links for those parts.
 * - terminar { id, partes: [{ n, etag }] }: joins the parts → the video is listed.
 * - cancelar { id }: drops an unfinished upload (a finished video is only removed by DELETE).
 */
export async function POST(request: NextRequest) {
  const denied = await guard(request)
  if (denied) return denied
  const b = (await request.json().catch(() => null)) as Record<string, unknown> | null
  if (!b) return json({ error: "bad-request" }, 400)
  try {
    if (b.accion === "crear") {
      const name = String(b.nombre ?? "").replace(/[^\p{L}\p{N}._ -]/gu, "_").slice(0, 120) || "video.mp4"
      const mime = typeof b.tipo === "string" && /^video\/[\w.+-]{1,40}$/.test(b.tipo) ? b.tipo : "video/mp4"
      const size = Number(b.tamano)
      const day = String(b.dia ?? "")
      const asked = Array.isArray(b.instalaciones) ? b.instalaciones.filter((x): x is string => typeof x === "string" && ID.test(x)).slice(0, 50) : []
      // A técnico tags their videos with their own jobs only.
      const tech = await technicianOf(request)
      const own = tech === null ? null : new Set((await jobsOf(tech)).map((j) => j.id))
      const jobs = own ? asked.filter((x) => own.has(x)) : asked
      if (!Number.isSafeInteger(size) || size <= 0 || !DAY.test(day)) return json({ error: "bad-request" }, 400)
      if (size > MAX_VIDEO_BYTES) return json({ error: "too-big" }, 413)
      const id = newId()
      const key = `videos/${day}/${id}-${name}`
      const uploadId = await createUpload(key, mime)
      const who = await whoIs(request)
      await getPool().query(`insert into install_videos (id, member, member_id, day, installation_ids, r2_key, upload_id, name, mime, size) values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`, [
        id,
        await editorOf(request),
        who?.member?.id ?? "",
        day,
        JSON.stringify(jobs),
        key,
        uploadId,
        name,
        mime,
        size,
      ])
      return json({ id, partBytes: PART_BYTES })
    }
    const id = String(b.id ?? "")
    const v = ID.test(id) ? await byId(id) : undefined
    // A técnico continues, finishes or cancels only their own uploads.
    if (!v || v.deleted_at || !(await mayUse(request, v))) return json({ error: "not-found" }, 404)
    if (b.accion === "firmar") {
      if (v.status !== "subiendo") return json({ error: "done" }, 409)
      const count = Math.ceil(Number(v.size) / PART_BYTES)
      const parts = Array.isArray(b.partes) ? [...new Set(b.partes.map(Number).filter((n) => Number.isInteger(n) && n >= 1 && n <= count))].slice(0, 20) : []
      return json({ urls: await signParts(v.r2_key, v.upload_id, parts) })
    }
    if (b.accion === "terminar") {
      if (v.status === "listo") return json({ video: shape(v) })
      const count = Math.ceil(Number(v.size) / PART_BYTES)
      const parts = Array.isArray(b.partes) ? b.partes.map((p) => ({ n: Number((p as { n?: unknown }).n), etag: String((p as { etag?: unknown }).etag ?? "") })).filter((p) => Number.isInteger(p.n) && p.etag) : []
      if (new Set(parts.map((p) => p.n)).size !== count) return json({ error: "parts" }, 400)
      await completeUpload(v.r2_key, v.upload_id, parts)
      await getPool().query(`update install_videos set status = 'listo', done_at = now() where id = $1`, [id])
      const done = await byId(id)
      return json({ video: done ? shape(done) : null })
    }
    if (b.accion === "cancelar") {
      if (v.status !== "subiendo") return json({ error: "done" }, 409)
      await abortUpload(v.r2_key, v.upload_id)
      await getPool().query(`update install_videos set deleted_at = now(), deleted_by = $2 where id = $1`, [id, `${await editorOf(request)} (subida cancelada)`])
      return json({ ok: true })
    }
    return json({ error: "bad-request" }, 400)
  } catch (e) {
    return fail(e)
  }
}

/** DELETE ?id=<id>: removes a video for good (admins only, one at a time); the row stays with who and when (Actividad). */
export async function DELETE(request: NextRequest) {
  const denied = await guard(request)
  if (denied) return denied
  if (!(await canChangeRouters(request))) return json({ error: "admins" }, 403)
  const id = request.nextUrl.searchParams.get("id") ?? ""
  try {
    const v = ID.test(id) ? await byId(id) : undefined
    if (!v || v.deleted_at) return json({ error: "not-found" }, 404)
    await (v.status === "listo" ? deleteObject(v.r2_key) : abortUpload(v.r2_key, v.upload_id))
    await getPool().query(`update install_videos set deleted_at = now(), deleted_by = $2 where id = $1`, [id, await editorOf(request)])
    return json({ ok: true })
  } catch (e) {
    return fail(e)
  }
}
