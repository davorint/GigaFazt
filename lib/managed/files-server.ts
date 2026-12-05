/**
 * Storage of change-log files: the private Blob store when the host has one (`administradas/<site>/<id>`), else the
 * table's `bytes` (local, dev). Server code only.
 */
import "server-only"
import { get, put } from "@vercel/blob"
import { blobOn } from "../contracts/storage"
import { getPool } from "../db/client"

export async function saveManagedFile(f: { id: string; siteId: string; changeId: string; name: string; mime: string; bytes: Buffer; by: string }): Promise<Date> {
  let path = ""
  if (blobOn()) {
    path = `administradas/${f.siteId}/${f.id}`
    await put(path, f.bytes, { access: "private", contentType: f.mime, addRandomSuffix: false })
  }
  const r = await getPool().query<{ uploaded_at: Date }>(
    `insert into managed_files (id, site_id, change_id, name, mime, size, bytes, blob_path, uploaded_by) values ($1, $2, $3, $4, $5, $6, $7, $8, $9) returning uploaded_at`,
    [f.id, f.siteId, f.changeId, f.name, f.mime, f.bytes.length, path ? null : f.bytes, path, f.by]
  )
  return r.rows[0].uploaded_at
}

export async function readManagedFile(id: string): Promise<{ name: string; mime: string; size: number; body: BodyInit } | null> {
  const r = await getPool().query<{ name: string; mime: string; bytes: Buffer | null; blob_path: string }>(`select name, mime, bytes, blob_path from managed_files where id = $1`, [id])
  const f = r.rows[0]
  if (!f) return null
  if (!f.blob_path) return f.bytes ? { name: f.name, mime: f.mime, size: f.bytes.length, body: new Uint8Array(f.bytes) as Uint8Array<ArrayBuffer> } : null
  const b = await get(f.blob_path, { access: "private", useCache: false })
  if (!b || b.statusCode !== 200) return null
  return { name: f.name, mime: f.mime, size: b.blob.size, body: b.stream }
}
