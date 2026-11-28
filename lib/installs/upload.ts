/**
 * Uploading a body-cam video from the phone straight to R2 (lib/installs/r2.ts signs, the phone sends): the file in
 * parts (the server says the size), three at a time, each part's ETag kept in this phone's IndexedDB with the file, so
 * a dropped signal or a closed tab goes on from the parts already sent instead of starting over. Browser only.
 */
import { readState } from "../sync/state"
import { dropUpload, keepUpload, type PendingUpload } from "./outbox"

const API = "/api/interno/instalaciones/video"
const AT_ONCE = 3

async function api<T>(body: object): Promise<T> {
  const r = await fetch(API, { method: "POST", headers: { "content-type": "application/json", "x-interno-nombre": encodeURIComponent(readState().name) }, body: JSON.stringify(body) })
  const b = (await r.json().catch(() => ({}))) as T & { error?: string }
  if (!r.ok) throw new Error(b.error ?? String(r.status))
  return b
}

/** Starts an upload and keeps it to resume (false keep = this phone can't hold the file: it still goes, without resume). */
export async function startUpload(file: File, day: string, installationIds: string[]): Promise<PendingUpload> {
  const { id, partBytes } = await api<{ id: string; partBytes: number }>({ accion: "crear", nombre: file.name, tipo: file.type || "video/mp4", tamano: file.size, dia: day, instalaciones: installationIds })
  const u: PendingUpload = { id, file, name: file.name, mime: file.type || "video/mp4", size: file.size, day, installationIds, parts: [], partSize: partBytes, at: new Date().toISOString() }
  await keepUpload(u)
  return u
}

/** Sends the parts still missing, then joins them. Throws on no signal (the upload stays kept for later). */
export async function runUpload(u: PendingUpload, onProgress: (sent: number) => void, signal: AbortSignal): Promise<void> {
  const count = Math.ceil(u.size / u.partSize)
  const done = new Map(u.parts.map((p) => [p.n, p.etag]))
  const sentBytes = () => [...done.keys()].reduce((a, n) => a + Math.min(u.partSize, u.size - (n - 1) * u.partSize), 0)
  onProgress(sentBytes())
  const missing = Array.from({ length: count }, (_, k) => k + 1).filter((n) => !done.has(n))
  for (let i = 0; i < missing.length; i += AT_ONCE * 2) {
    const batch = missing.slice(i, i + AT_ONCE * 2)
    const { urls } = await api<{ urls: Record<number, string> }>({ accion: "firmar", id: u.id, partes: batch })
    for (let j = 0; j < batch.length; j += AT_ONCE) {
      await Promise.all(
        batch.slice(j, j + AT_ONCE).map(async (n) => {
          const body = u.file.slice((n - 1) * u.partSize, Math.min(u.size, n * u.partSize))
          const r = await fetch(urls[n], { method: "PUT", body, signal })
          const etag = r.headers.get("ETag")
          if (!r.ok || !etag) throw new Error(r.ok ? "no-etag" : `put ${r.status}`)
          done.set(n, etag)
          onProgress(sentBytes())
        })
      )
      await keepUpload({ ...u, parts: [...done].map(([n, etag]) => ({ n, etag })) })
    }
  }
  await api({ accion: "terminar", id: u.id, partes: [...done].map(([n, etag]) => ({ n, etag })) })
  await dropUpload(u.id)
}

export async function cancelUpload(u: PendingUpload): Promise<void> {
  await api({ accion: "cancelar", id: u.id }).catch(() => undefined)
  await dropUpload(u.id)
}
