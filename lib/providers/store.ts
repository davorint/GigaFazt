/** Providers saved on this phone (lib/sync/local-db.ts), like the surveys and the materials list. */
import { isReady, readList, ready, subscribeKey, writeList } from "../sync/local-db"
import { noteStorageFull } from "../sync/storage-full"
import { decodeProvider, mergeProviders, type Provider } from "./model"
import { markChanged } from "../sync/state"

const KEY = "gigafazt-proveedores"

export type ProviderStore = { loaded: boolean; persisted: boolean; list: Provider[] }

const SERVER: ProviderStore = { loaded: false, persisted: true, list: [] }
let current: ProviderStore | null = null
const listeners = new Set<() => void>()

function load(): ProviderStore {
  try {
    const v = readList(KEY)
    const list = v ? v.list.map(decodeProvider).filter((x): x is Provider => x !== null) : []
    return { loaded: true, persisted: true, list }
  } catch {
    return { loaded: true, persisted: false, list: current?.list ?? [] }
  }
}

function write(list: Provider[]) {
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

export function subscribeProviders(cb: () => void) {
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

export const providersSnapshot = (): ProviderStore => {
  if (current) return current
  // Until the phone's storage has loaded, the screens show their loading state (never an empty list as if real).
  if (!isReady()) {
    void ready()
    return SERVER
  }
  return (current = load())
}
export const providersServerSnapshot = (): ProviderStore => SERVER

const list = () => providersSnapshot().list

export function saveProvider(p: Provider) {
  const next = { ...p, updatedAt: new Date().toISOString() }
  const l = list()
  write(l.some((x) => x.id === p.id) ? l.map((x) => (x.id === p.id ? next : x)) : [...l, next])
  markChanged("providers", [p.id])
}
export function deleteProvider(id: string) {
  write(list().filter((x) => x.id !== id))
  markChanged("providers", [id], true)
}
export function importProviders(incoming: Provider[]) {
  const r = mergeProviders(list(), incoming)
  write(r.list)
  markChanged("providers", incoming.filter((x) => r.list.some((y) => y.id === x.id && y.updatedAt === x.updatedAt)).map((x) => x.id))
  return r
}

/** Records from the database (sync): replaced or removed as they are, not marked as edits to send. */
export function applyRemoteProviders(upserts: Provider[], deletes: string[]) {
  if (!upserts.length && !deletes.length) return
  const byId = new Map(list().map((x) => [x.id, x]))
  for (const u of upserts) byId.set(u.id, u)
  for (const d of deletes) byId.delete(d)
  write([...byId.values()])
}
