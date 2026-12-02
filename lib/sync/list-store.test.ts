import { beforeEach, describe, expect, it, vi } from "vitest"
import { freshBrowser, settle } from "./test-env"

type Note = { id: string; title: string; updatedAt: string }
const decode = (v: unknown): Note | null => (v && typeof v === "object" && typeof (v as Note).id === "string" ? { ...(v as Note) } : null)

/** A page: a fresh module graph with a notes store, ready. */
async function page() {
  vi.resetModules()
  const { createListStore } = await import("./list-store")
  const db = await import("./local-db")
  const store = createListStore("gigafazt-notas", "notes", decode)
  await db.ready()
  return { store, db }
}

describe("a list store on the phone storage", () => {
  beforeEach(() => {
    freshBrowser()
  })

  it("says it isn't loaded before the storage is ready, never an empty list as if it were real", async () => {
    vi.resetModules()
    const { createListStore } = await import("./list-store")
    const db = await import("./local-db")
    const store = createListStore("gigafazt-notas", "notes", decode)
    expect(store.snapshot().loaded).toBe(false)
    const seen = vi.fn()
    store.subscribe(seen)
    await db.ready()
    expect(seen).toHaveBeenCalled()
    expect(store.snapshot()).toMatchObject({ loaded: true, list: [] })
  })

  it("a save is there on the next page", async () => {
    const a = await page()
    a.store.subscribe(() => {})
    a.store.save({ id: "n1", title: "Hola", updatedAt: "" })
    await a.db.flush()
    const b = await page()
    expect(b.store.list().map((x) => x.title)).toEqual(["Hola"])
  })

  it("another tab's save reaches this tab's screen", async () => {
    const a = await page()
    const seen = vi.fn()
    a.store.subscribe(seen)
    const b = await page()
    b.store.save({ id: "n2", title: "Desde otra pestaña", updatedAt: "" })
    await b.db.flush()
    await settle()
    expect(seen).toHaveBeenCalled()
    expect(a.store.list().map((x) => x.id)).toEqual(["n2"])
  })
})
