import { beforeEach, describe, expect, it, vi } from "vitest"
import { SYNC_KINDS } from "./protocol"
import { freshBrowser, settle } from "./test-env"

/** A page: fresh module graph, storage ready. */
async function page() {
  vi.resetModules()
  const state = await import("./state")
  const db = await import("./local-db")
  await db.ready()
  return { state, db }
}

describe("sync bookkeeping on the phone storage", () => {
  beforeEach(() => {
    freshBrowser()
  })

  it("an empty phone reads the same shape as before", async () => {
    const { state } = await page()
    const s = state.readState()
    expect(s.name).toBe("")
    expect(s.adopted).toBe(false)
    for (const k of SYNC_KINDS) {
      expect(s.rev[k]).toBe(0)
      expect(s.meta[k]).toEqual({})
    }
  })

  it("name, rev and unsent marks survive a reload, from IndexedDB (not the old localStorage key)", async () => {
    const ls = freshBrowser()
    const a = await page()
    a.state.setName("Ana")
    a.state.markChanged("clients", ["c1"])
    a.state.updateState((s) => {
      s.rev.clients = 9
    })
    await settle()
    await a.db.flush()
    const b = await page()
    const s = b.state.readState()
    expect(s.name).toBe("Ana")
    expect(s.rev.clients).toBe(9)
    expect(s.meta.clients.c1).toMatchObject({ v: null, dirty: 1 })
    expect(ls.getItem("gigafazt-sync")).toBeNull()
  })

  it("adopting marks only the records without bookkeeping", async () => {
    const { state } = await page()
    state.updateState((s) => {
      s.meta.notes.n1 = { v: 3, dirty: 0, at: "x" }
    })
    const local = Object.fromEntries(SYNC_KINDS.map((k) => [k, [] as string[]])) as Record<(typeof SYNC_KINDS)[number], string[]>
    local.notes = ["n1", "n2"]
    state.adoptLocal(local)
    const s = state.readState()
    expect(s.meta.notes.n1).toEqual({ v: 3, dirty: 0, at: "x" })
    expect(s.meta.notes.n2).toMatchObject({ v: null, dirty: 1 })
    expect(s.adopted).toBe(true)
  })

  it("concurrent mark: an edit in another tab while this tab's send is in flight stays unsent", async () => {
    const a = await page()
    a.state.markChanged("notes", ["n1"])
    await settle()
    await a.db.flush()
    // Tab A sends n1 with dirty 1...
    const sent = a.state.readState().meta.notes.n1.dirty
    // ...meanwhile tab B (another page on the same phone) edits n1 again.
    const b = await page()
    b.state.markChanged("notes", ["n1"])
    await settle()
    await b.db.flush()
    // A's answer arrives: saved as version 5; it clears the mark only if nothing changed since it was sent.
    await a.state.updateKind("notes", ["n1"], (meta) => {
      const m = meta.n1
      meta.n1 = { ...m, v: 5, dirty: m.dirty === sent ? 0 : m.dirty }
    })
    expect(a.state.readState().meta.notes.n1.dirty).toBeGreaterThan(0)
    const c = await page()
    expect(c.state.readState().meta.notes.n1).toMatchObject({ v: 5 })
    expect(c.state.readState().meta.notes.n1.dirty).toBeGreaterThan(0)
  })

  it("without IndexedDB it keeps the old localStorage format", async () => {
    const ls = freshBrowser({ idb: false })
    const { state } = await page()
    state.setName("Luis")
    state.markChanged("payments", ["p1"])
    const saved = JSON.parse(ls.getItem("gigafazt-sync") ?? "{}")
    expect(saved.name).toBe("Luis")
    expect(saved.meta.payments.p1).toMatchObject({ v: null, dirty: 1 })
  })
})
