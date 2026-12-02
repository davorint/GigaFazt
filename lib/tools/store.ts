/**
 * Tools saved on this phone (lib/sync/local-db.ts) and synced through the database (lib/sync), like the materials list: the
 * first time, the starter list is saved so its fixed ids stay put. Other tabs follow through the storage event.
 */
import { isReady, readList, ready, subscribeKey, writeList } from "../sync/local-db"
import { noteStorageFull } from "../sync/storage-full"
import { typeOldStarter, decodeTool, starterTools, type Tool } from "./model"
import { markChanged, readState } from "../sync/state"

const KEY = "gigafazt-herramientas"

export type ToolStore = { loaded: boolean; persisted: boolean; list: Tool[] }

const SERVER: ToolStore = { loaded: false, persisted: true, list: [] }
let current: ToolStore | null = null
const listeners = new Set<() => void>()

function load(): ToolStore {
  try {
    const v = readList(KEY)
    if (v === null) {
      const list = starterTools()
      writeList(KEY, 2, list)
      return { loaded: true, persisted: true, list }
    }
    let list = v.list.map(decodeTool).filter((x): x is Tool => x !== null)
    // Saved before tools had types (v 1): the starters get theirs, once.
    if (v.v === 1) {
      const before = list
      list = list.map(typeOldStarter)
      writeList(KEY, 2, list)
      // The ones the database already has are sent with their type (after this read, not during it).
      const meta = readState().meta.tools
      const typed = list.filter((x, i) => x !== before[i] && meta[x.id]).map((x) => x.id)
      if (typed.length) setTimeout(() => markChanged("tools", typed), 0)
    }
    return { loaded: true, persisted: true, list }
  } catch {
    return { loaded: true, persisted: false, list: current?.list ?? starterTools() }
  }
}

function write(list: Tool[]) {
  let persisted = true
  try {
    writeList(KEY, 2, list)
  } catch {
    noteStorageFull()
    persisted = false
  }
  current = { loaded: true, persisted, list }
  listeners.forEach((l) => l())
}

export function subscribeTools(cb: () => void) {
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

export const toolsSnapshot = (): ToolStore => {
  if (current) return current
  // Until the phone's storage has loaded, the screens show their loading state (never an empty list as if real).
  if (!isReady()) {
    void ready()
    return SERVER
  }
  return (current = load())
}
export const toolsServerSnapshot = (): ToolStore => SERVER

const list = () => toolsSnapshot().list

export function saveTool(x: Tool) {
  const next = { ...x, updatedAt: new Date().toISOString() }
  const l = list()
  write(l.some((y) => y.id === x.id) ? l.map((y) => (y.id === x.id ? next : y)) : [next, ...l])
  markChanged("tools", [x.id])
}

export function deleteTool(id: string) {
  write(list().filter((x) => x.id !== id))
  markChanged("tools", [id], true)
}

/** Records from the database (sync): replaced or removed as they are, not marked as edits to send. */
export function applyRemoteTools(upserts: Tool[], deletes: string[]) {
  if (!upserts.length && !deletes.length) return
  const byId = new Map(list().map((x) => [x.id, x]))
  for (const u of upserts) byId.set(u.id, u)
  for (const d of deletes) byId.delete(d)
  write([...byId.values()])
}
