/**
 * The master materials list on this phone (lib/sync/local-db.ts), like the surveys: the first time, the starting list is
 * saved so its ids stay put (surveys point to items by id). Other tabs follow through the storage event.
 */
import { isReady, readList, ready, subscribeKey, writeList } from "../sync/local-db"
import { noteStorageFull } from "../sync/storage-full"
import { typeOldStarter, decodeItem, mergeItems, starterCatalog, withEffective, type Item } from "./catalog"
import { markChanged, readState } from "../sync/state"
import { remapMaterialRefs } from "../survey/store"

const KEY = "gigafazt-materiales"

export type CatalogStore = { loaded: boolean; persisted: boolean; items: Item[] }

const SERVER: CatalogStore = { loaded: false, persisted: true, items: [] }
let current: CatalogStore | null = null
const listeners = new Set<() => void>()

function load(): CatalogStore {
  try {
    const v = readList(KEY)
    if (v === null) {
      const items = starterCatalog()
      writeList(KEY, 2, items)
      return { loaded: true, persisted: true, items }
    }
    let items = v.list.map(decodeItem).filter((x): x is Item => x !== null)
    // Saved before materials had types (v 1): the starters get theirs, once.
    if (v.v === 1) {
      const before = items
      items = items.map(typeOldStarter)
      writeList(KEY, 2, items)
      // The ones the database already has are sent with their type (after this read, not during it).
      const meta = readState().meta.materials
      const typed = items.filter((x, i) => x !== before[i] && meta[x.id]).map((x) => x.id)
      if (typed.length) setTimeout(() => markChanged("materials", typed), 0)
    }
    return { loaded: true, persisted: true, items }
  } catch {
    return { loaded: true, persisted: false, items: current?.items ?? starterCatalog() }
  }
}

function write(items: Item[]) {
  let persisted = true
  try {
    writeList(KEY, 2, items)
  } catch {
    noteStorageFull()
    persisted = false
  }
  current = { loaded: true, persisted, items }
  listeners.forEach((l) => l())
}

export function subscribeCatalog(cb: () => void) {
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

export const catalogSnapshot = (): CatalogStore => {
  if (current) return current
  // Until the phone's storage has loaded, the screens show their loading state (never an empty list as if real).
  if (!isReady()) {
    void ready()
    return SERVER
  }
  return (current = load())
}
export const catalogServerSnapshot = (): CatalogStore => SERVER

const items = () => catalogSnapshot().items

export function saveItem(raw: Item) {
  // Its price and supplier always come from its offers.
  const it = withEffective(raw)
  const list = items()
  write(list.some((x) => x.id === it.id) ? list.map((x) => (x.id === it.id ? it : x)) : [...list, it])
  markChanged("materials", [it.id])
}
export function deleteItem(id: string) {
  write(items().filter((x) => x.id !== id))
  markChanged("materials", [id], true)
}
/** A list from a file (replaces items with the same id) or the items a survey carries (only adds missing ones). */
export function importItems(incoming: Item[], replace: boolean) {
  const before = new Map(items().map((x) => [x.id, x]))
  const r = mergeItems(items(), incoming, replace)
  write(r.list)
  // What actually changed here (added, or replaced on purpose) is sent.
  markChanged("materials", incoming.filter((x) => !before.has(x.id) || (replace && JSON.stringify(before.get(x.id)) !== JSON.stringify(x))).map((x) => x.id))
  return r
}

/** Records from the database (sync): replaced or removed as they are, not marked as edits to send. */
export function applyRemoteItems(upserts: Item[], deletes: string[]) {
  if (!upserts.length && !deletes.length) return
  const byId = new Map(items().map((x) => [x.id, x]))
  for (const u of upserts) byId.set(u.id, u)
  for (const d of deletes) byId.delete(d)
  write([...byId.values()])
}

/** The database already has this untouched starter item under another id: use that one (surveys follow). */
export function remapItem(from: string, to: string) {
  const list = items()
  const has = list.some((x) => x.id === to)
  write(has ? list.filter((x) => x.id !== from) : list.map((x) => (x.id === from ? { ...x, id: to } : x)))
  remapMaterialRefs(from, to)
}

