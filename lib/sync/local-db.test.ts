import { beforeEach, describe, expect, it } from "vitest"
import { freshBrowser, reopen, settle } from "./test-env"

type Rec = { id: string; name: string; updatedAt: string }
const rec = (id: string, name = id): Rec => ({ id, name, updatedAt: "2026-12-02T00:00:00.000Z" })

describe("phone storage in IndexedDB (design 2026-12-02)", () => {
  beforeEach(() => {
    freshBrowser()
  })

  it("round trip: what was written is there on the next page, in the same order", async () => {
    const a = await reopen()
    a.writeList("gigafazt-notas", 1, [rec("c"), rec("a"), rec("b")])
    await a.flush()
    const b = await reopen()
    expect(b.mode()).toBe("idb")
    expect(b.readList("gigafazt-notas")).toEqual({ v: 1, list: [rec("c"), rec("a"), rec("b")] })
  })

  it("a new record put first stays first", async () => {
    const a = await reopen()
    a.writeList("gigafazt-notas", 1, [rec("a"), rec("b")])
    a.writeList("gigafazt-notas", 1, [rec("z"), rec("a"), rec("b")])
    await a.flush()
    const b = await reopen()
    expect(b.readList("gigafazt-notas")?.list.map((x) => (x as Rec).id)).toEqual(["z", "a", "b"])
  })

  it("only the records that changed are written", async () => {
    const a = await reopen()
    const list = Array.from({ length: 1000 }, (_, i) => rec(`r${i}`))
    a.writeList("gigafazt-pagos", 1, list)
    await a.flush()
    const before = a.stats().rowsWritten
    a.writeList("gigafazt-pagos", 1, list.map((x, i) => (i === 500 ? { ...x, name: "cambiado" } : x)))
    await a.flush()
    expect(a.stats().rowsWritten - before).toBe(1)
    const b = await reopen()
    expect((b.readList("gigafazt-pagos")?.list[500] as Rec).name).toBe("cambiado")
  })

  it("equal copies (a store's decoded records after a reload) aren't written again", async () => {
    const a = await reopen()
    a.writeList("gigafazt-pagos", 1, [rec("a"), rec("b")])
    await a.flush()
    const b = await reopen()
    const before = b.stats().rowsWritten
    b.writeList("gigafazt-pagos", 1, (b.readList("gigafazt-pagos")?.list as Rec[]).map((x) => ({ ...x })))
    await b.flush()
    expect(b.stats().rowsWritten - before).toBe(0)
  })

  it("two tabs adding different records to the same group both keep theirs", async () => {
    const a = await reopen()
    const ids = Array.from({ length: 400 }, (_, i) => `x${i}`)
    const [one, two] = ids.filter((id, _, all) => all.some((o) => o !== id && a.bucketOf(o) === a.bucketOf(id))).slice(0, 1).flatMap((id) => [id, ids.find((o) => o !== id && a.bucketOf(o) === a.bucketOf(id))!])
    const b = await reopen()
    // Each tab knows nothing of the other's record when it saves.
    a.writeList("gigafazt-notas", 1, [rec(one)])
    b.writeList("gigafazt-notas", 1, [rec(two)])
    await a.flush()
    await b.flush()
    const c = await reopen()
    expect((c.readList("gigafazt-notas")?.list as Rec[]).map((x) => x.id).sort()).toEqual([one, two].sort())
  })

  it("a record missing from the list is deleted", async () => {
    const a = await reopen()
    a.writeList("gigafazt-notas", 1, [rec("a"), rec("b")])
    a.writeList("gigafazt-notas", 1, [rec("b")])
    await a.flush()
    const b = await reopen()
    expect(b.readList("gigafazt-notas")?.list).toEqual([rec("b")])
  })

  it("a key that never stored anything reads null; an emptied one reads an empty list", async () => {
    const a = await reopen()
    expect(a.readList("gigafazt-materiales")).toBeNull()
    a.writeList("gigafazt-notas", 1, [])
    await a.flush()
    const b = await reopen()
    expect(b.readList("gigafazt-notas")).toEqual({ v: 1, list: [] })
  })

  it("before it's ready it says so instead of answering empty", async () => {
    const { vi } = await import("vitest")
    vi.resetModules()
    const m = await import("./local-db")
    expect(m.isReady()).toBe(false)
    expect(() => m.readList("gigafazt-notas")).toThrow(m.NotReady)
    await m.ready()
    expect(m.isReady()).toBe(true)
  })

  it("small values (kv) survive a reload", async () => {
    const a = await reopen()
    a.kvSet("sync", { name: "Ana", adopted: true })
    await a.flush()
    const b = await reopen()
    expect(b.kvGet("sync")).toEqual({ name: "Ana", adopted: true })
  })

  it("without IndexedDB it works exactly as before, on localStorage", async () => {
    const ls = freshBrowser({ idb: false })
    ls.setItem("gigafazt-materiales", JSON.stringify({ v: 2, items: [rec("m1")] }))
    const a = await reopen()
    expect(a.mode()).toBe("local")
    expect(a.readList("gigafazt-materiales")).toEqual({ v: 2, list: [rec("m1")] })
    a.writeList("gigafazt-notas", 1, [rec("n1")])
    expect(JSON.parse(ls.getItem("gigafazt-notas") ?? "")).toEqual({ v: 1, list: [rec("n1")] })
    a.writeList("gigafazt-materiales", 2, [rec("m2")])
    expect(JSON.parse(ls.getItem("gigafazt-materiales") ?? "")).toEqual({ v: 2, items: [rec("m2")] })
  })
})

describe("settle helper", () => {
  it("is usable", async () => {
    await settle()
  })
})
