/**
 * What this browser knows about syncing (lib/sync/local-db.ts: IndexedDB, one row per record's entry; the old
 * localStorage key where IndexedDB can't be used, read fresh on every use so several tabs agree): the name the
 * phone gave ("¿Quién eres?"), the last `rev` pulled per kind, and per record the server version it was based on and
 * whether it has edits not sent yet. The stores call `markChanged` on every local save, delete and import; the engine
 * (engine.ts) listens and sends.
 *
 * Records this browser had before syncing existed have no entry here and aren't sent until "Subir lo de este
 * navegador" (`adoptLocal`), so a phone never pushes old data by surprise.
 */
import { NAME_KEY, isReady, kvGet, kvSet, metaMemory, metaOf, metaTx, metaWrite, mode, subscribeMeta, type Meta } from "./local-db"
import { noteStorageFull } from "./storage-full"
import type { SyncKind } from "./protocol"
import { SYNC_KINDS } from "./protocol"

const KEY = "gigafazt-sync"

export type { Meta }
export type SyncState = {
  name: string
  adopted: boolean
  rev: Record<SyncKind, number>
  meta: Record<SyncKind, Record<string, Meta>>
}

const empty = (): SyncState => ({
  name: "",
  adopted: false,
  rev: { surveys: 0, materials: 0, providers: 0, clients: 0, sites: 0, tools: 0, stock: 0, units: 0, reports: 0, payments: 0, notes: 0, rolls: 0, toolbuys: 0, agenda: 0, porpagar: 0, porcobrar: 0, contratos: 0, proyectos: 0, instalaciones: 0, ajustes: 0, prospectos: 0, oportunidades: 0, ordenes: 0, administradas: 0 },
  meta: { surveys: {}, materials: {}, providers: {}, clients: {}, sites: {}, tools: {}, stock: {}, units: {}, reports: {}, payments: {}, notes: {}, rolls: {}, toolbuys: {}, agenda: {}, porpagar: {}, porcobrar: {}, contratos: {}, proyectos: {}, instalaciones: {}, ajustes: {}, prospectos: {}, oportunidades: {}, ordenes: {}, administradas: {} },
})

/** IndexedDB holds it (after the phone's storage loaded and the old data moved). */
const inDb = () => isReady() && mode() === "idb"

/** The name, readable before IndexedDB loads (screens read it while rendering). */
function storedName(): string {
  try {
    return window.localStorage.getItem(NAME_KEY) ?? ""
  } catch {
    return ""
  }
}

/** Don't change what it returns in place: use `updateState`. */
export function readState(): SyncState {
  if (inDb()) {
    const h = (kvGet("sync") ?? {}) as { name?: unknown; adopted?: unknown; rev?: Partial<Record<SyncKind, unknown>> }
    const s = empty()
    s.name = (storedName() || (typeof h.name === "string" ? h.name : "")).slice(0, 40)
    s.adopted = h.adopted === true
    for (const k of SYNC_KINDS) {
      const r = h.rev?.[k]
      if (typeof r === "number" && Number.isFinite(r) && r >= 0) s.rev[k] = r
      s.meta[k] = metaOf(k)
    }
    return s
  }
  try {
    const raw = window.localStorage.getItem(KEY)
    if (!raw) return { ...empty(), name: storedName().slice(0, 40) }
    const v = JSON.parse(raw) as Partial<SyncState>
    const s = empty()
    if (typeof v.name === "string") s.name = v.name.slice(0, 40)
    s.adopted = v.adopted === true
    for (const k of SYNC_KINDS) {
      const r = v.rev?.[k]
      if (typeof r === "number" && Number.isFinite(r) && r >= 0) s.rev[k] = r
      const m = v.meta?.[k]
      if (m && typeof m === "object") s.meta[k] = m
    }
    return s
  } catch {
    return empty()
  }
}

const listeners = new Set<() => void>()
/** Called after every change to the sync state (UI) and every local edit (engine). */
export function onSyncChange(cb: () => void) {
  listeners.add(cb)
  return () => {
    listeners.delete(cb)
  }
}
const emit = () => listeners.forEach((l) => l())

export function writeState(s: SyncState) {
  try {
    if (s.name !== storedName()) window.localStorage.setItem(NAME_KEY, s.name)
  } catch {
    // Blocked storage: the name lives in the sync state below too.
  }
  if (inDb()) {
    kvSet("sync", { name: s.name, adopted: s.adopted, rev: s.rev })
    for (const k of SYNC_KINDS) {
      const cur = metaOf(k)
      const next = s.meta[k]
      if (next === cur) continue
      const changes: Record<string, Meta | null> = {}
      for (const id of Object.keys(next)) if (next[id] !== cur[id]) changes[id] = next[id]
      for (const id of Object.keys(cur)) if (!(id in next)) changes[id] = null
      if (Object.keys(changes).length) metaWrite(k, changes)
    }
    emit()
    return
  }
  try {
    window.localStorage.setItem(KEY, JSON.stringify(s))
  } catch {
    noteStorageFull()
    // Storage blocked: the stores already say so; sync just won't remember between visits.
  }
  emit()
}

/** Changes the state read fresh from storage (several tabs share it). */
export function updateState(fn: (s: SyncState) => void) {
  const s = readState()
  // In IndexedDB mode readState hands out the memory copy: work on copies so writeState can tell what changed.
  if (inDb()) for (const k of SYNC_KINDS) s.meta[k] = { ...s.meta[k] }
  fn(s)
  writeState(s)
}

/**
 * Changes some records' entries of one kind on the stored copy, in one transaction (IndexedDB): another tab's edit
 * made meanwhile is seen, so its unsent mark is never overwritten (the engine applies a sync's answer with this).
 * `fn` gets the current entries of `ids` (absent = none) and changes them in place.
 */
export async function updateKind(kind: SyncKind, ids: string[], fn: (meta: Record<string, Meta>) => void): Promise<void> {
  if (!inDb()) {
    updateState((s) => fn(s.meta[kind]))
    return
  }
  await metaTx(kind, ids, fn)
  emit()
}

/** The last change number pulled for a kind (only grows). */
export function setRev(kind: SyncKind, rev: number) {
  updateState((s) => {
    s.rev[kind] = Math.max(s.rev[kind], rev)
  })
}

/** A local save, delete or import: these records have edits to send. */
export function markChanged(kind: SyncKind, ids: string[], deleted = false) {
  if (typeof window === "undefined" || !ids.length) return
  const at = new Date().toISOString()
  if (inDb()) {
    // This page sees it at once; the stored counter is raised on the stored value (another tab may have raised it).
    const mem = metaOf(kind)
    metaMemory(kind, Object.fromEntries(ids.map((id) => [id, { v: mem[id]?.v ?? null, dirty: (mem[id]?.dirty ?? 0) + 1, del: deleted || undefined, at }])))
    emit()
    void metaTx(kind, ids, (cur) => {
      for (const id of ids) cur[id] = { v: cur[id]?.v ?? mem[id]?.v ?? null, dirty: (cur[id]?.dirty ?? 0) + 1, del: deleted || undefined, at }
    }).then(emit, () => noteStorageFull())
    return
  }
  updateState((s) => {
    for (const id of ids) {
      const m = s.meta[kind][id]
      s.meta[kind][id] = { v: m?.v ?? null, dirty: (m?.dirty ?? 0) + 1, del: deleted || undefined, at }
    }
  })
}

export function setName(name: string) {
  updateState((s) => {
    s.name = name.trim().slice(0, 40)
  })
}

/** "Subir lo de este navegador": every local record not known to sync becomes a change to send. */
export function adoptLocal(local: Record<SyncKind, string[]>) {
  const at = new Date().toISOString()
  updateState((s) => {
    for (const k of SYNC_KINDS) for (const id of local[k]) if (!s.meta[k][id]) s.meta[k][id] = { v: null, dirty: 1, at }
    s.adopted = true
  })
}

/**
 * Every local edit not sent yet, counted (each save adds one to its record's counter; a sync that sends it brings the
 * record back to 0). It only grows with a new edit: the engine schedules a sync when it grows, never on its own writes.
 */
export const dirtyTotal = (s: SyncState) => SYNC_KINDS.reduce((n, k) => n + Object.values(s.meta[k]).reduce((a, m) => a + (m.dirty > 0 ? m.dirty : 0), 0), 0)

/** How many records have edits not sent yet. */
export const pendingCount = (s: SyncState) => SYNC_KINDS.reduce((n, k) => n + Object.values(s.meta[k]).filter((m) => m.dirty > 0).length, 0)

// Another tab changed the bookkeeping (IndexedDB): this page's listeners (sync bar, engine) look again.
if (typeof window !== "undefined") subscribeMeta(() => emit())
