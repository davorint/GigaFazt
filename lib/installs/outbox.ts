/**
 * Instalaciones on the phone: readings waiting for signal (basements and risers often have none) and the state of a
 * video upload in progress, in this phone's IndexedDB (they hold image and video files, which localStorage can't).
 * A reading keeps its own id from the start, so sending it twice keeps it once. Browser only; every call fails soft.
 */
const DB = "gigafazt-instalaciones"
const READINGS = "lecturas"
const UPLOADS = "videos"

/** A reading as the form sends it (POST /api/interno/instalaciones/lectura fields) plus its photo. */
export type PendingReading = { id: string; fields: Record<string, string>; photo: Blob | null; photoName: string; at: string }
/** A video being uploaded: the file (kept so a closed tab can go on), its server id and the parts already sent. */
export type PendingUpload = { id: string; file: Blob; name: string; mime: string; size: number; day: string; installationIds: string[]; parts: { n: number; etag: string }[]; partSize: number; at: string }

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") return reject(new Error("no-idb"))
    const req = indexedDB.open(DB, 1)
    req.onupgradeneeded = () => {
      req.result.createObjectStore(READINGS, { keyPath: "id" })
      req.result.createObjectStore(UPLOADS, { keyPath: "id" })
    }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error ?? new Error("idb"))
  })
}

async function tx<T>(store: string, mode: IDBTransactionMode, run: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open()
  try {
    return await new Promise<T>((resolve, reject) => {
      const r = run(db.transaction(store, mode).objectStore(store))
      r.onsuccess = () => resolve(r.result)
      r.onerror = () => reject(r.error ?? new Error("idb"))
    })
  } finally {
    db.close()
  }
}

const safe = async <T>(f: () => Promise<T>, fallback: T): Promise<T> => {
  try {
    return await f()
  } catch {
    return fallback
  }
}

export const keepReading = (r: PendingReading) => safe(() => tx(READINGS, "readwrite", (s) => s.put(r)).then(() => true), false)
export const waitingReadings = () => safe(() => tx(READINGS, "readonly", (s) => s.getAll() as IDBRequest<PendingReading[]>), [] as PendingReading[])
export const dropReading = (id: string) => safe(() => tx(READINGS, "readwrite", (s) => s.delete(id)).then(() => undefined), undefined)

export const keepUpload = (u: PendingUpload) => safe(() => tx(UPLOADS, "readwrite", (s) => s.put(u)).then(() => true), false)
export const waitingUploads = () => safe(() => tx(UPLOADS, "readonly", (s) => s.getAll() as IDBRequest<PendingUpload[]>), [] as PendingUpload[])
export const dropUpload = (id: string) => safe(() => tx(UPLOADS, "readwrite", (s) => s.delete(id)).then(() => undefined), undefined)
