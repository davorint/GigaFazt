/** Deployment locations saved on this phone (lib/sync/local-db.ts) and synced through the database (lib/sync), like the surveys. */
import { isReady, readList, ready, subscribeKey, writeList } from "../sync/local-db"
import { noteStorageFull } from "../sync/storage-full"
import { decodeSite, type Site } from "./model"
import { markChanged } from "../sync/state"

const KEY = "gigafazt-despliegues"

export type SiteStore = { loaded: boolean; persisted: boolean; list: Site[] }

const SERVER: SiteStore = { loaded: false, persisted: true, list: [] }
let current: SiteStore | null = null
const listeners = new Set<() => void>()

function load(): SiteStore {
  try {
    const v = readList(KEY)
    const list = v ? v.list.map(decodeSite).filter((x): x is Site => x !== null) : []
    return { loaded: true, persisted: true, list }
  } catch {
    return { loaded: true, persisted: false, list: current?.list ?? [] }
  }
}

function write(list: Site[]) {
  let persisted = true
  try {
    writeList(KEY, 1, list)
  } catch {
    noteStorageFull()
    persisted = false
  }
  current = { loaded: true, persisted, list }
  listeners.forEach((l) => l())
}

export function subscribeSites(cb: () => void) {
  listeners.add(cb)
  // Another tab saved this list, or the phone's storage just finished loading.
  const off = subscribeKey(KEY, () => {
    current = null
    cb()
  })
  return () => {
    listeners.delete(cb)
    off()
  }
}

export const sitesSnapshot = (): SiteStore => {
  if (current) return current
  // Until the phone's storage has loaded, the screens show their loading state (never an empty list as if real).
  if (!isReady()) {
    void ready()
    return SERVER
  }
  return (current = load())
}
export const sitesServerSnapshot = (): SiteStore => SERVER

const list = () => sitesSnapshot().list

export function saveSite(c: Site) {
  const next = { ...c, updatedAt: new Date().toISOString() }
  const l = list()
  write(l.some((x) => x.id === c.id) ? l.map((x) => (x.id === c.id ? next : x)) : [next, ...l])
  markChanged("sites", [c.id])
}

export function deleteSite(id: string) {
  write(list().filter((x) => x.id !== id))
  markChanged("sites", [id], true)
}

/** Records from the database (sync): replaced or removed as they are, not marked as edits to send. */
export function applyRemoteSites(upserts: Site[], deletes: string[]) {
  if (!upserts.length && !deletes.length) return
  const byId = new Map(list().map((x) => [x.id, x]))
  for (const u of upserts) byId.set(u.id, u)
  for (const d of deletes) byId.delete(d)
  write([...byId.values()])
}
