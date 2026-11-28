import { describe, expect, it } from "vitest"
import { decodeSite, newPort, newRoom, newSite, newTower, type Site } from "../sites/model"
import { decodeNode, decodeNodes, newNode, outputsOf } from "./model"
import { apartmentPoints, expectedAt, freeOutputs, orphans, pathTo, pointsOf, sameApartment, treeOrder } from "./tree"

const ID = (n: number) => `node-${String(n).padStart(4, "0")}`

/** Port → base 1:8 (room) → floor box 1:8 on tower A floor 3, output 2 = apartment 302. Default optics: tx 3, 3 fixed connectors × 0.5, splices 0.1. */
function fixture(): Site {
  const port = newPort({ id: "port-00001", port: "0/1/0" })
  const room = newRoom({ id: "room-00001", ports: [port] })
  const tower = newTower({ id: "towr-00001", name: "A", floors: 10 })
  const base = newNode({ id: ID(1), kind: "plc", ratio: 8, place: { roomId: room.id, towerId: "", floor: null }, parent: { portId: port.id, nodeId: "", output: 1 } })
  const box = newNode({ id: ID(2), kind: "caja", ratio: 8, place: { roomId: "", towerId: tower.id, floor: 3 }, parent: { portId: "", nodeId: base.id, output: 3 }, apartments: { 2: "302" } })
  return newSite({ rooms: [room], towers: [tower], optical: [base, box] })
}

describe("optical tree (Instalaciones)", () => {
  it("counts each splitter, its two splices and the fixed connectors", () => {
    const s = fixture()
    // 3 − 1.5 − (10.7 + 0.2) − (10.7 + 0.2) = −20.3
    expect(expectedAt(s, ID(2), 2)).toBe(-20.3)
    expect(expectedAt(s, ID(1), 3)).toBe(-9.4)
    // The far end of a drop adds one connector (0.5).
    expect(expectedAt(s, ID(2), 2, "extremo")).toBe(-20.8)
  })

  it("takes an FBT's small or large side by output, and counts known fiber", () => {
    const s = fixture()
    const tap = newNode({ id: ID(3), kind: "fbt", tap: 10, parent: { portId: "", nodeId: ID(1), output: 1 }, meters: 1000 })
    const t = { ...s, optical: [...s.optical, tap] }
    // 3 − 1.5 − 10.9 − (11.0 + 0.2 + 0.35) = −20.95 → −20.9 (one decimal, half up)
    expect(expectedAt(t, ID(3), 1)).toBe(-20.9)
    expect(expectedAt(t, ID(3), 2)).toBe(-10.6)
    expect(outputsOf(tap)).toBe(2)
  })

  it("gives no expectation for a broken path or a loop", () => {
    const s = fixture()
    const lost = newNode({ id: ID(5), parent: { portId: "", nodeId: ID(9), output: 1 } })
    const a = newNode({ id: ID(6), parent: { portId: "", nodeId: ID(7), output: 1 } })
    const b = newNode({ id: ID(7), parent: { portId: "", nodeId: ID(6), output: 1 } })
    const t = { ...s, optical: [...s.optical, lost, a, b] }
    expect(pathTo(t, ID(5))).toBeNull()
    expect(expectedAt(t, ID(6), 1)).toBeNull()
    expect(orphans(t).map((n) => n.id).sort()).toEqual([ID(5), ID(6), ID(7)])
    expect(treeOrder(t, "port-00001").map((x) => [x.node.id, x.depth])).toEqual([[ID(1), 0], [ID(2), 1]])
  })

  it("lists the points of a job: every output, or an apartment's box output and drop end", () => {
    const s = fixture()
    expect(pointsOf(s, [ID(2)]).map((p) => p.output)).toEqual([1, 2, 3, 4, 5, 6, 7, 8])
    expect(apartmentPoints(s, "towr-00001", "3-02").map((p) => [p.nodeId, p.output, p.at, p.expected])).toEqual([
      [ID(2), 2, "salida", -20.3],
      [ID(2), 2, "extremo", -20.8],
    ])
    const outlet = newNode({ id: ID(4), kind: "roseta", parent: { portId: "", nodeId: ID(2), output: 2 } })
    const t = { ...s, optical: [...s.optical, outlet] }
    expect(apartmentPoints(t, "towr-00001", "302")[1]).toMatchObject({ nodeId: ID(4), output: 1, at: "salida" })
    expect(apartmentPoints(s, "towr-00001", "901")).toEqual([])
    expect(freeOutputs(t, t.optical[1])).toEqual([1, 3, 4, 5, 6, 7, 8])
  })

  it("matches apartments written differently", () => {
    expect(sameApartment("302", "3-02")).toBe(true)
    expect(sameApartment("PB", "pb")).toBe(true)
    expect(sameApartment("302", "303")).toBe(false)
    expect(sameApartment("", "")).toBe(false)
  })

  it("decodes field by field and drops what can't be pointed at", () => {
    expect(decodeNode({ kind: "plc" })).toBeNull()
    const n = decodeNode({ id: ID(1), kind: "fbt", tap: 7, ratio: 3, apartments: { 2: "302", 99: "x", a: "y" }, origin: "campo", reviewed: "yes" })
    expect(n).toMatchObject({ kind: "fbt", tap: 10, ratio: 0, apartments: { 2: "302" }, origin: "campo", reviewed: false })
    expect(decodeNodes([{ id: ID(1) }, { id: ID(1) }, 4]).length).toBe(1)
    const back = decodeSite(JSON.parse(JSON.stringify(fixture())))
    expect(back?.optical.length).toBe(2)
    expect(back?.optics.txDbm).toBe(3)
    expect(decodeSite({ id: "site-00001" })?.optical).toEqual([])
  })
})
