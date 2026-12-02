import { IDBObjectStore } from "fake-indexeddb"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { freshBrowser, reopen, type MemoryStorage } from "./test-env"

const client = (id: string) => ({ id, name: `Cliente ${id}`, updatedAt: "2026-12-01T00:00:00.000Z" })
const pay = (id: string) => ({ id, clientId: "c1", amount: 396, date: "2026-12-01", updatedAt: "2026-12-01T00:00:00.000Z" })

/** A phone as it is today: records, unsent edits, a local delete, a record never uploaded, a preference. */
function seedOldPhone(ls: MemoryStorage) {
  ls.setItem("gigafazt-clientes", JSON.stringify({ v: 1, list: [client("c1"), client("c2"), client("c3")] }))
  ls.setItem("gigafazt-pagos", JSON.stringify({ v: 1, list: [pay("p1"), pay("p2")] }))
  ls.setItem("gigafazt-materiales", JSON.stringify({ v: 2, items: [{ id: "starter-1", name: "Drop" }] }))
  ls.setItem(
    "gigafazt-sync",
    JSON.stringify({
      name: "Ana",
      adopted: true,
      rev: { clients: 7, payments: 3 },
      meta: {
        clients: { c1: { v: 4, dirty: 0, at: "a" }, c2: { v: 2, dirty: 2, at: "b" }, gone: { v: 5, dirty: 1, del: true, at: "c" } },
        payments: { p1: { v: 1, dirty: 0, at: "d" } },
      },
    })
  )
  ls.setItem("gigafazt-acceso", JSON.stringify({ admin: true, role: "oficina" }))
}

describe("moving a phone's data from localStorage to IndexedDB, once", () => {
  let ls: MemoryStorage
  beforeEach(() => {
    ls = freshBrowser()
    seedOldPhone(ls)
  })
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it("moves everything, keeps unsent edits and local deletes, then clears only the moved keys", async () => {
    const a = await reopen()
    expect(a.mode()).toBe("idb")
    expect(a.readList("gigafazt-clientes")).toEqual({ v: 1, list: [client("c1"), client("c2"), client("c3")] })
    expect(a.readList("gigafazt-pagos")?.list).toEqual([pay("p1"), pay("p2")])
    expect(a.readList("gigafazt-materiales")).toEqual({ v: 2, list: [{ id: "starter-1", name: "Drop" }] })
    expect(a.metaOf("clients")).toEqual({ c1: { v: 4, dirty: 0, at: "a" }, c2: { v: 2, dirty: 2, at: "b" }, gone: { v: 5, dirty: 1, del: true, at: "c" } })
    // c3 had no bookkeeping (never uploaded): it still has none, so it isn't sent by surprise.
    expect(a.metaOf("clients").c3).toBeUndefined()
    expect(a.kvGet("sync")).toEqual({ name: "Ana", adopted: true, rev: { clients: 7, payments: 3 } })
    for (const k of ["gigafazt-clientes", "gigafazt-pagos", "gigafazt-materiales", "gigafazt-sync"]) expect(ls.getItem(k)).toBeNull()
    expect(ls.getItem("gigafazt-acceso")).not.toBeNull()
    // And it's in IndexedDB, not only in memory.
    const b = await reopen()
    expect(b.readList("gigafazt-pagos")?.list).toEqual([pay("p1"), pay("p2")])
    expect(b.metaOf("clients").c2).toEqual({ v: 2, dirty: 2, at: "b" })
  })

  it("a failed move leaves localStorage as it was, runs this visit on it, and is tried again next time", async () => {
    const put = vi.spyOn(IDBObjectStore.prototype, "put").mockImplementation(() => {
      throw new DOMException("full", "QuotaExceededError")
    })
    const a = await reopen()
    expect(a.mode()).toBe("local")
    expect(ls.getItem("gigafazt-clientes")).not.toBeNull()
    expect(ls.getItem("gigafazt-sync")).not.toBeNull()
    expect(a.readList("gigafazt-clientes")?.list).toHaveLength(3)
    put.mockRestore()
    const b = await reopen()
    expect(b.mode()).toBe("idb")
    expect(b.readList("gigafazt-clientes")?.list).toHaveLength(3)
    expect(ls.getItem("gigafazt-clientes")).toBeNull()
  })

  it("runs once: data written after the move isn't replaced by anything left in localStorage", async () => {
    const a = await reopen()
    a.writeList("gigafazt-pagos", 1, [pay("p9")])
    await a.flush()
    ls.setItem("gigafazt-pagos", JSON.stringify({ v: 1, list: [pay("old")] }))
    const b = await reopen()
    expect(b.readList("gigafazt-pagos")?.list).toEqual([pay("p9")])
  })

  it("IndexedDB that never answers (a Safari bug): before the move, this visit runs on localStorage after 8 s", async () => {
    vi.useFakeTimers()
    try {
      ;(globalThis as Record<string, unknown>).indexedDB = { open: () => ({}) }
      vi.resetModules()
      const m = await import("./local-db")
      let done = false
      void m.ready().then(() => (done = true))
      await vi.advanceTimersByTimeAsync(7000)
      expect(done).toBe(false)
      await vi.advanceTimersByTimeAsync(2000)
      expect(done).toBe(true)
      expect(m.mode()).toBe("local")
      expect(m.readList("gigafazt-clientes")?.list).toHaveLength(3)
    } finally {
      vi.useRealTimers()
    }
  })

  it("IndexedDB that never answers after the move: keeps waiting (localStorage is empty by then), never runs on it", async () => {
    await reopen()
    expect(ls.getItem("gigafazt-datos-movido")).toBe("1")
    vi.useFakeTimers()
    try {
      ;(globalThis as Record<string, unknown>).indexedDB = { open: () => ({}) }
      vi.resetModules()
      const m = await import("./local-db")
      let done = false
      void m.ready().then(() => (done = true))
      await vi.advanceTimersByTimeAsync(60000)
      expect(done).toBe(false)
      expect(m.isReady()).toBe(false)
    } finally {
      vi.useRealTimers()
    }
  })

  it("a brand-new phone (nothing in localStorage) starts empty in IndexedDB", async () => {
    freshBrowser()
    const a = await reopen()
    expect(a.mode()).toBe("idb")
    expect(a.readList("gigafazt-clientes")).toBeNull()
    expect(a.kvGet("migrated")).toBe(true)
  })
})
