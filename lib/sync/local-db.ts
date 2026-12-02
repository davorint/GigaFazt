/**
 * Where /interno keeps its synced records on the phone (design docs/superpowers/specs/2026-12-02-idb-storage-design.md):
 * IndexedDB, everything also in memory so the stores and screens stay synchronous. Records (and their sync
 * bookkeeping) are kept in 64 groups per kind, a record's group fixed by its id: reading 90,000 records one row each
 * took 4.4 s in Chromium, in groups 0.15 s. A save rewrites only the groups of the records that changed, each read and
 * written in one transaction, so two tabs never overwrite each other's records. Other tabs follow through a
 * BroadcastChannel. Without IndexedDB (or when moving the
 * old data failed this visit) it works exactly as before, on localStorage, with the same keys and JSON shapes.
 *
 * Stores call `readList` / `writeList` with their old localStorage key; the sync bookkeeping (lib/sync/state.ts) uses
 * the `meta*` and `kv*` functions. Browser only.
 */
import { noteStorageFull } from "./storage-full"
import type { SyncKind } from "./protocol"

export type Meta = {
  /** Server version this copy is based on; null = never synced. */
  v: number | null
  /** Edits not sent yet (a counter: an edit made while a send is in flight keeps it dirty). */
  dirty: number
  del?: boolean
  /** When it was last edited here (ISO). */
  at: string
}
type Rec = { id: string }
type Row = { key: string; id: string; seq: number; data: unknown }
/** A group of one list's records: id → [order, record]. */
type Bucket = { key: string; b: number; items: Record<string, [number, unknown]> }
/** A group of one kind's sync bookkeeping. */
type MetaBucket = { kind: string; b: number; items: Record<string, Meta> }

/** Groups per kind. */
const BUCKETS = 64
/** A record's group: FNV-1a of its id. */
export function bucketOf(id: string): number {
  let h = 0x811c9dc5
  for (let i = 0; i < id.length; i++) {
    h ^= id.charCodeAt(i)
    h = Math.imul(h, 0x01000193)
  }
  return (h >>> 0) % BUCKETS
}
type List = { v: number; list: Rec[]; seq: Map<string, number>; min: number; max: number }

/** Asked before `ready()` finished: the caller shows its loading state instead of an empty list. */
export class NotReady extends Error {
  constructor() {
    super("local-db: not ready")
  }
}

const DB_NAME = "gigafazt-datos"
const CHANNEL = "gigafazt-datos"
/** Old localStorage lists that keep their records under "items" instead of "list". */
const ITEMS_KEYS = new Set(["gigafazt-materiales"])

let db: IDBDatabase | null = null
let currentMode: "idb" | "local" = "local"
let opening: Promise<void> | null = null
let isOpen = false
let channel: BroadcastChannel | null = null

const lists = new Map<string, List>()
const metas = new Map<string, Record<string, Meta>>()
const kv = new Map<string, unknown>()

const pendRows = new Map<string, Map<string, [number, unknown] | null>>()
const pendListV = new Map<string, number>()
const pendMeta = new Map<string, Map<string, Meta | null>>()
const pendKv = new Map<string, unknown>()
let scheduled = false
let chain: Promise<void> = Promise.resolve()
let rowsWritten = 0

const keyListeners = new Map<string, Set<() => void>>()
const metaListeners = new Set<() => void>()

// ── Opening ─────────────────────────────────────────────────────────────────

/** Opens the database, moves the old localStorage data once, loads everything into memory. Safe to call often. */
export function ready(): Promise<void> {
  return (opening ??= open())
}
export const isReady = () => isOpen
export const mode = () => currentMode
export const stats = () => ({ rowsWritten })

const req = <T>(r: IDBRequest<T>) =>
  new Promise<T>((ok, fail) => {
    r.onsuccess = () => ok(r.result)
    r.onerror = () => fail(r.error)
  })
const done = (tx: IDBTransaction) =>
  new Promise<void>((ok, fail) => {
    tx.oncomplete = () => ok()
    tx.onerror = () => fail(tx.error)
    tx.onabort = () => fail(tx.error ?? new Error("abort"))
  })

function openDb(): Promise<IDBDatabase> {
  const r = indexedDB.open(DB_NAME, 1)
  r.onupgradeneeded = () => {
    const d = r.result
    d.createObjectStore("recs", { keyPath: ["key", "b"] }).createIndex("key", "key")
    d.createObjectStore("metas", { keyPath: ["kind", "b"] }).createIndex("kind", "kind")
    d.createObjectStore("kv")
  }
  return req(r)
}

/** Set in localStorage once the old data moved: after that, localStorage holds none of it. */
const MOVED_KEY = "gigafazt-datos-movido"
/** A Safari bug can leave indexedDB.open unanswered: nudged at 4 s; before the move, localStorage is used at 8 s. */
const NUDGE_MS = 4000
const GIVE_UP_MS = 8000

/** Opens IndexedDB; resolves null when it never answers and the old localStorage can still be used this visit. */
function openOrGiveUp(): Promise<IDBDatabase | null> {
  let moved = false
  try {
    moved = window.localStorage.getItem(MOVED_KEY) === "1"
  } catch {
    moved = false
  }
  return new Promise((ok, fail) => {
    openDb().then(ok, fail)
    // The known workaround: asking for the database list wakes it up.
    setTimeout(() => void (indexedDB as IDBFactory & { databases?: () => Promise<unknown> }).databases?.().catch(() => null), NUDGE_MS)
    // After the move, localStorage is empty: waiting (screens keep loading) beats showing nothing as if real.
    if (!moved) setTimeout(() => ok(null), GIVE_UP_MS)
  })
}

async function open() {
  try {
    if (typeof indexedDB === "undefined" || !indexedDB) throw new Error("no indexedDB")
    const d = await openOrGiveUp()
    if (!d) throw new Error("indexedDB did not answer")
    if (await moveFromLocalStorage(d)) {
      await loadAll(d)
      db = d
      currentMode = "idb"
      listen()
      // Ask the browser not to clear this data when the phone runs low on space (it may say no; the server keeps
      // everything, only edits not sent yet would be at risk).
      void navigator.storage?.persist?.().catch(() => false)
    } else d.close()
  } catch {
    db = null
    currentMode = "local"
  }
  isOpen = true
  keyListeners.forEach((set) => set.forEach((l) => l()))
  metaListeners.forEach((l) => l())
}

/** The sync bookkeeping's old localStorage key. */
const SYNC_KEY = "gigafazt-sync"
/** The person's name ("¿Quién eres?"), kept in localStorage so it can be read before IndexedDB loads. */
export const NAME_KEY = "gigafazt-nombre"
/** The synced lists' old localStorage keys (preferences stay in localStorage). */
const LIST_KEYS = [
  "gigafazt-clientes",
  "gigafazt-materiales",
  "gigafazt-proveedores",
  "gigafazt-despliegues",
  "gigafazt-levantamientos",
  "gigafazt-herramientas",
  "gigafazt-agenda",
  "gigafazt-contratos",
  "gigafazt-cuentas-por-pagar",
  "gigafazt-cuentas-por-cobrar",
  "gigafazt-instalaciones",
  "gigafazt-notas",
  "gigafazt-pagos",
  "gigafazt-proyectos",
  "gigafazt-reportes",
  "gigafazt-bobinas",
  "gigafazt-movimientos",
  "gigafazt-equipos",
  "gigafazt-compras-herramientas",
]

type Locks = { request: (name: string, fn: () => Promise<boolean>) => Promise<boolean> }

/**
 * Once per phone: copies the old localStorage data (records, sync bookkeeping with its unsent edits and local deletes)
 * into IndexedDB in one transaction, counts it back, and only then marks it moved and removes the old keys. True when
 * IndexedDB holds the phone's data; false (localStorage untouched) when anything failed, to try again next visit.
 * One tab at a time.
 */
async function moveFromLocalStorage(d: IDBDatabase): Promise<boolean> {
  const run = async (): Promise<boolean> => {
    if ((await req(d.transaction("kv", "readonly").objectStore("kv").get("migrated"))) === true) {
      window.localStorage.setItem(MOVED_KEY, "1")
      return true
    }
    const found: { key: string; v: number; byId: Map<string, Rec> }[] = []
    for (const key of LIST_KEYS) {
      const raw = window.localStorage.getItem(key)
      if (raw === null) continue
      let o: { v?: unknown; list?: unknown; items?: unknown }
      try {
        o = JSON.parse(raw)
      } catch {
        continue // unreadable today too: left where it is
      }
      const list = Array.isArray(o?.list) ? o.list : Array.isArray(o?.items) ? o.items : []
      const byId = new Map<string, Rec>()
      for (const x of list as Rec[]) if (x && typeof x.id === "string") byId.set(x.id, x)
      found.push({ key, v: typeof o?.v === "number" ? o.v : 1, byId })
    }
    let sync: { name?: unknown; adopted?: unknown; rev?: unknown; meta?: Record<string, Record<string, Meta>> } | null = null
    try {
      const raw = window.localStorage.getItem(SYNC_KEY)
      sync = raw ? JSON.parse(raw) : null
    } catch {
      sync = null
    }
    const metaByKind = new Map<string, Map<string, Meta>>()
    for (const [kind, entries] of Object.entries(sync?.meta ?? {}))
      if (entries && typeof entries === "object")
        for (const [id, m] of Object.entries(entries)) if (m && typeof m === "object") (metaByKind.get(kind) ?? metaByKind.set(kind, new Map()).get(kind)!).set(id, m)

    const tx = d.transaction(["recs", "metas", "kv"], "readwrite")
    try {
      for (const f of found) {
        const groups = new Map<number, Bucket>()
        let seq = 0
        for (const [id, data] of f.byId) {
          const b = bucketOf(id)
          ;(groups.get(b) ?? groups.set(b, { key: f.key, b, items: {} }).get(b)!).items[id] = [seq++, data]
        }
        for (const g of groups.values()) tx.objectStore("recs").put(g)
        tx.objectStore("kv").put(f.v, `listV:${f.key}`)
      }
      for (const [kind, entries] of metaByKind) {
        const groups = new Map<number, MetaBucket>()
        for (const [id, m] of entries) {
          const b = bucketOf(id)
          ;(groups.get(b) ?? groups.set(b, { kind, b, items: {} }).get(b)!).items[id] = m
        }
        for (const g of groups.values()) tx.objectStore("metas").put(g)
      }
      if (sync) tx.objectStore("kv").put({ name: sync.name, adopted: sync.adopted, rev: sync.rev }, "sync")
    } catch (e) {
      tx.abort()
      throw e
    }
    await done(tx)

    // Counted back before anything old is removed.
    const check = d.transaction(["recs", "metas"], "readonly")
    const count = (groups: { items: object }[]) => groups.reduce((n, g) => n + Object.keys(g.items).length, 0)
    const recCounts = await Promise.all(found.map(async (f) => count((await req(check.objectStore("recs").index("key").getAll(f.key))) as Bucket[])))
    const kinds = [...metaByKind.keys()]
    const metaCounts = await Promise.all(kinds.map(async (k) => count((await req(check.objectStore("metas").index("kind").getAll(k))) as MetaBucket[])))
    if (found.some((f, i) => recCounts[i] !== f.byId.size)) return false
    if (kinds.some((k, i) => metaCounts[i] !== metaByKind.get(k)!.size)) return false

    const mark = d.transaction("kv", "readwrite")
    mark.objectStore("kv").put(true, "migrated")
    await done(mark)
    window.localStorage.setItem(MOVED_KEY, "1")
    for (const f of found) window.localStorage.removeItem(f.key)
    // The name stays readable at once (screens read it while rendering, before IndexedDB has loaded).
    if (sync && typeof sync.name === "string" && sync.name) window.localStorage.setItem(NAME_KEY, sync.name)
    if (sync) window.localStorage.removeItem(SYNC_KEY)
    return true
  }
  try {
    const locks = (typeof navigator !== "undefined" ? (navigator as Navigator & { locks?: Locks }).locks : undefined) ?? null
    return locks ? await locks.request("gigafazt-move", run) : await run()
  } catch {
    return false
  }
}

async function loadAll(d: IDBDatabase) {
  const tx = d.transaction(["recs", "metas", "kv"], "readonly")
  const [groups, metaGroups, kvKeys, kvValues] = await Promise.all([
    req(tx.objectStore("recs").getAll()) as Promise<Bucket[]>,
    req(tx.objectStore("metas").getAll()) as Promise<MetaBucket[]>,
    req(tx.objectStore("kv").getAllKeys()),
    req(tx.objectStore("kv").getAll()),
  ])
  kvKeys.forEach((k, i) => kv.set(String(k), kvValues[i]))
  const byKey = new Map<string, Row[]>()
  for (const g of groups) {
    const into = byKey.get(g.key) ?? byKey.set(g.key, []).get(g.key)!
    for (const r of rowsOf(g)) into.push(r)
  }
  for (const [k, v] of kv) if (k.startsWith("listV:")) lists.set(k.slice(6), toList(v as number, byKey.get(k.slice(6)) ?? []))
  for (const g of metaGroups) metas.set(g.kind, Object.assign(metas.get(g.kind) ?? {}, g.items))
}

const rowsOf = (g: Bucket): Row[] => Object.entries(g.items).map(([id, [seq, data]]) => ({ key: g.key, id, seq, data }))

function toList(v: number, rows: Row[]): List {
  rows.sort((a, b) => a.seq - b.seq)
  const seq = new Map(rows.map((r) => [r.id, r.seq]))
  return { v, list: rows.map((r) => r.data as Rec), seq, min: rows.length ? rows[0].seq : 0, max: rows.length ? rows[rows.length - 1].seq : -1 }
}

// ── Lists ───────────────────────────────────────────────────────────────────

/** A store's records as it last saved them; null when that key never stored anything. */
export function readList(key: string): { v: number; list: unknown[] } | null {
  if (!isOpen) throw new NotReady()
  if (currentMode === "local") {
    const raw = window.localStorage.getItem(key)
    if (raw === null) return null
    const o = JSON.parse(raw) as { v?: unknown; list?: unknown; items?: unknown }
    const list = Array.isArray(o?.list) ? o.list : Array.isArray(o?.items) ? o.items : []
    return { v: typeof o?.v === "number" ? o.v : 1, list }
  }
  const l = lists.get(key)
  return l ? { v: l.v, list: l.list } : null
}

/** Saves a store's whole list; only records that changed (or left) reach IndexedDB. Local mode throws like setItem. */
export function writeList(key: string, v: number, list: Rec[]) {
  if (!isOpen) throw new NotReady()
  if (currentMode === "local") {
    window.localStorage.setItem(key, JSON.stringify(ITEMS_KEYS.has(key) ? { v, items: list } : { v, list }))
    return
  }
  const prev = lists.get(key)
  const prevById = new Map((prev?.list ?? []).map((x) => [x.id, x]))
  const seq = prev?.seq ?? new Map<string, number>()
  let min = prev?.min ?? 0
  let max = prev?.max ?? -1
  const pend = pendRows.get(key) ?? new Map<string, [number, unknown] | null>()
  const seen = new Set<string>()
  list.forEach((x, i) => {
    seen.add(x.id)
    const old = prevById.get(x.id)
    if (old === x || (old && JSON.stringify(old) === JSON.stringify(x))) return
    // Order on the next load: the first save keeps the list's order; later, a new record put first goes before the
    // rest and any other new one after them (a record moved within the list keeps its place).
    if (!seq.has(x.id)) {
      if (!prev) {
        seq.set(x.id, i)
        max = Math.max(max, i)
      } else if (i === 0 && prev.list.length) seq.set(x.id, --min)
      else seq.set(x.id, ++max)
    }
    pend.set(x.id, [seq.get(x.id)!, x])
  })
  for (const id of prevById.keys())
    if (!seen.has(id)) {
      pend.set(id, null)
      seq.delete(id)
    }
  lists.set(key, { v, list, seq, min, max })
  pendRows.set(key, pend)
  if (!prev || prev.v !== v) pendListV.set(key, v)
  schedule()
}

/** Another tab changed this key (or the database just opened): read it again. */
export function subscribeKey(key: string, cb: () => void) {
  const set = keyListeners.get(key) ?? keyListeners.set(key, new Set()).get(key)!
  set.add(cb)
  const onStorage = (e: StorageEvent) => {
    if (currentMode === "local" && e.key === key) cb()
  }
  window.addEventListener("storage", onStorage)
  return () => {
    set.delete(cb)
    window.removeEventListener("storage", onStorage)
  }
}

// ── Small values ────────────────────────────────────────────────────────────

export const kvGet = (name: string): unknown => kv.get(name)
export function kvSet(name: string, value: unknown) {
  kv.set(name, value)
  if (currentMode !== "idb") return
  pendKv.set(name, value)
  schedule()
}

// ── Sync bookkeeping ────────────────────────────────────────────────────────

/** The memory copy of one kind's bookkeeping (do not mutate; copy first). */
export const metaOf = (kind: SyncKind): Record<string, Meta> => metas.get(kind) ?? {}

/** Saves bookkeeping entries (null = remove). */
export function metaWrite(kind: SyncKind, changes: Record<string, Meta | null>) {
  const mem = { ...metaOf(kind) }
  const pend = pendMeta.get(kind) ?? new Map<string, Meta | null>()
  for (const [id, m] of Object.entries(changes)) {
    if (m) mem[id] = m
    else delete mem[id]
    pend.set(id, m)
  }
  metas.set(kind, mem)
  if (currentMode !== "idb") return
  pendMeta.set(kind, pend)
  schedule()
}

/**
 * Changes some records' bookkeeping on the database's current copy, in one transaction, so another tab's edit made in
 * the meantime is never overwritten (an unsent mark can't be lost). `fn` gets the current entries of `ids` (missing =
 * absent) and changes them in place; a deleted key removes the entry. Memory follows once it's stored.
 */
export async function metaTx(kind: SyncKind, ids: string[], fn: (cur: Record<string, Meta>) => void): Promise<void> {
  if (currentMode !== "idb" || !db) {
    const cur: Record<string, Meta> = {}
    for (const id of ids) if (metaOf(kind)[id]) cur[id] = { ...metaOf(kind)[id] }
    fn(cur)
    metaWrite(kind, Object.fromEntries(ids.map((id) => [id, cur[id] ?? null])))
    return
  }
  await flush()
  const tx = db.transaction("metas", "readwrite")
  const store = tx.objectStore("metas")
  const bs = [...new Set(ids.map(bucketOf))]
  const groups = new Map<number, MetaBucket>()
  const got = await Promise.all(bs.map((b) => req(store.get([kind, b])) as Promise<MetaBucket | undefined>))
  got.forEach((g, i) => groups.set(bs[i], g ?? { kind, b: bs[i], items: {} }))
  const cur: Record<string, Meta> = {}
  for (const id of ids) {
    const m = groups.get(bucketOf(id))!.items[id]
    if (m) cur[id] = { ...m }
  }
  fn(cur)
  for (const id of ids) {
    const g = groups.get(bucketOf(id))!
    if (cur[id]) g.items[id] = cur[id]
    else delete g.items[id]
  }
  for (const g of groups.values()) {
    if (Object.keys(g.items).length) store.put(g)
    else store.delete([kind, g.b])
  }
  await done(tx)
  const mem = { ...metaOf(kind) }
  for (const id of ids) {
    if (cur[id]) mem[id] = cur[id]
    else delete mem[id]
  }
  metas.set(kind, mem)
  channel?.postMessage({ meta: kind, ids })
  metaListeners.forEach((l) => l())
}

/** Changes this page's memory copy only (the database is changed by `metaTx`, which then brings memory in line). */
export function metaMemory(kind: SyncKind, changes: Record<string, Meta | null>) {
  const mem = { ...metaOf(kind) }
  for (const [id, m] of Object.entries(changes)) {
    if (m) mem[id] = m
    else delete mem[id]
  }
  metas.set(kind, mem)
}

/** Removes all of one kind's bookkeeping. */
export function metaClear(kind: SyncKind) {
  metaWrite(kind, Object.fromEntries(Object.keys(metaOf(kind)).map((id) => [id, null])))
}

/** Another tab changed bookkeeping. */
export function subscribeMeta(cb: () => void) {
  metaListeners.add(cb)
  return () => {
    metaListeners.delete(cb)
  }
}

// ── Writing ─────────────────────────────────────────────────────────────────

function schedule() {
  if (scheduled) return
  scheduled = true
  queueMicrotask(() => {
    scheduled = false
    void flush()
  })
}

/** Resolves when everything saved so far is in IndexedDB. */
export function flush(): Promise<void> {
  chain = chain.then(writeOut, writeOut)
  return chain
}

async function writeOut() {
  if (!db || (!pendRows.size && !pendMeta.size && !pendKv.size && !pendListV.size)) return
  const rows = new Map(pendRows)
  const meta = new Map(pendMeta)
  const kvs = new Map(pendKv)
  const listV = new Map(pendListV)
  pendRows.clear()
  pendMeta.clear()
  pendKv.clear()
  pendListV.clear()
  let n = 0
  try {
    const tx = db.transaction(["recs", "metas", "kv"], "readwrite")
    const r = tx.objectStore("recs")
    const m = tx.objectStore("metas")
    const k = tx.objectStore("kv")
    // Each touched group is read as stored now (another tab may have changed it) and written back with this page's
    // changes on top: only these records change in it.
    const jobs: Promise<void>[] = []
    for (const [key, items] of rows) {
      for (const x of items.values()) if (x) n++
      for (const [b, ops] of byBucket(items)) jobs.push(applyOps(r, [key, b], () => ({ key, b, items: {} }), ops))
    }
    for (const [kind, items] of meta) for (const [b, ops] of byBucket(items)) jobs.push(applyOps(m, [kind, b], () => ({ kind, b, items: {} }), ops))
    for (const [name, value] of kvs) k.put(value, name)
    for (const [key, v] of listV) k.put(v, `listV:${key}`)
    await Promise.all(jobs)
    await done(tx)
    rowsWritten += n
    channel?.postMessage({ keys: [...new Set([...rows.keys(), ...listV.keys()])], metaIds: [...meta].map(([kind, items]) => [kind, [...items.keys()]]), kv: [...kvs.keys()] })
  } catch {
    // Quota or a blocked database: memory keeps the change for this visit; the sync bar warns it may be lost.
    noteStorageFull()
  }
}

function byBucket<T>(items: Map<string, T | null>): Map<number, [string, T | null][]> {
  const out = new Map<number, [string, T | null][]>()
  for (const [id, x] of items) {
    const b = bucketOf(id)
    ;(out.get(b) ?? out.set(b, []).get(b)!).push([id, x])
  }
  return out
}

/** Reads one group as stored now, applies these changes (null = remove), writes it back (or removes it if empty). */
async function applyOps<T>(store: IDBObjectStore, key: [string, number], empty: () => { items: Record<string, T> }, ops: [string, T | null][]) {
  const g = ((await req(store.get(key))) as { items: Record<string, T> } | undefined) ?? empty()
  for (const [id, x] of ops) {
    if (x) g.items[id] = x
    else delete g.items[id]
  }
  if (Object.keys(g.items).length) store.put(g)
  else store.delete(key)
}

// ── Other tabs ──────────────────────────────────────────────────────────────

type Message = { keys?: string[]; metaIds?: [string, string[]][]; meta?: string; ids?: string[]; kv?: string[] }

function listen() {
  if (typeof BroadcastChannel === "undefined") return
  channel = new BroadcastChannel(CHANNEL)
  channel.onmessage = (e: MessageEvent<Message>) => void reload(e.data)
}

async function reload(msg: Message) {
  if (!db) return
  const tx = db.transaction(["recs", "metas", "kv"], "readonly")
  const keys = msg.keys ?? []
  const metaIds: [string, string[]][] = [...(msg.metaIds ?? []), ...(msg.meta ? [[msg.meta, msg.ids ?? []] as [string, string[]]] : [])]
  const metaAt = async (kind: string, id: string) => ((await req(tx.objectStore("metas").get([kind, bucketOf(id)]))) as MetaBucket | undefined)?.items[id]
  const [rowSets, metaSets, kvVals, listVs] = await Promise.all([
    Promise.all(keys.map(async (key) => ((await req(tx.objectStore("recs").index("key").getAll(key))) as Bucket[]).flatMap(rowsOf))),
    Promise.all(metaIds.map(([kind, ids]) => Promise.all(ids.map((id) => metaAt(kind, id))))),
    Promise.all((msg.kv ?? []).map((name) => req(tx.objectStore("kv").get(name)))),
    Promise.all(keys.map((key) => req(tx.objectStore("kv").get(`listV:${key}`)))),
  ])
  keys.forEach((key, i) => {
    if (typeof listVs[i] === "number") lists.set(key, toList(listVs[i] as number, rowSets[i]))
  })
  metaIds.forEach(([kind, ids], i) => {
    const mem = { ...(metas.get(kind) ?? {}) }
    ids.forEach((id, j) => {
      const m = metaSets[i][j]
      if (m) mem[id] = m
      else delete mem[id]
    })
    metas.set(kind, mem)
  })
  ;(msg.kv ?? []).forEach((name, i) => kv.set(name, kvVals[i]))
  keys.forEach((key) => keyListeners.get(key)?.forEach((l) => l()))
  if (metaIds.length || msg.kv?.length) metaListeners.forEach((l) => l())
}
