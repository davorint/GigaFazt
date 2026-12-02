/**
 * Test helpers for the phone storage (lib/sync/local-db.ts) under Vitest's node environment: a fresh fake IndexedDB,
 * a Map-backed localStorage and a `window`, and a way to load the module again as a new page would. Tests only.
 */
import { IDBFactory, IDBKeyRange } from "fake-indexeddb"
import { vi } from "vitest"

export class MemoryStorage {
  map = new Map<string, string>()
  get length() {
    return this.map.size
  }
  key = (i: number) => [...this.map.keys()][i] ?? null
  getItem = (k: string) => this.map.get(k) ?? null
  setItem = (k: string, v: string) => void this.map.set(k, String(v))
  removeItem = (k: string) => void this.map.delete(k)
  clear = () => this.map.clear()
}

/** A clean browser: new IndexedDB, new localStorage. `idb: false` = a browser without IndexedDB. */
export function freshBrowser({ idb = true }: { idb?: boolean } = {}) {
  const g = globalThis as Record<string, unknown>
  g.window = globalThis
  // The storage event never fires between test "pages"; the stores only need to be able to listen.
  g.addEventListener ??= () => {}
  g.removeEventListener ??= () => {}
  g.localStorage = new MemoryStorage()
  g.indexedDB = idb ? new IDBFactory() : undefined
  g.IDBKeyRange = IDBKeyRange
  return g.localStorage as MemoryStorage
}

/** The storage module as a newly opened page sees it (same IndexedDB and localStorage, fresh memory). */
export async function reopen() {
  vi.resetModules()
  const m = await import("./local-db")
  await m.ready()
  return m
}

/** Lets queued writes reach IndexedDB. */
export const settle = async () => {
  for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0))
}
