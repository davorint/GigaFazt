import { describe, expect, it } from "vitest"
import { newNode } from "../optical/model"
import { keepSiteButFieldNodes, networkView, newPort, newRoom, newRoomCarrier, newSite, newTower } from "../sites/model"
import { assignedTo, decodeInstallation, jobPoints, keepAssignment, newInstallation } from "./model"
import { DEFAULT_LIMITS, current, decodeLimits, parseDbm, readingStatus, type Reading } from "./reading"

const r = (p: Partial<Reading>): Reading => ({ id: "r-000001", installationId: "inst-00001", siteId: "site-00001", nodeId: "node-00001", output: 1, at: "salida", dbm: -20, wavelength: 1490, expected: null, status: "bien", reason: "", replacesId: "", photoId: "", measuredAt: "", receivedAt: "2026-11-28T10:00:00Z", lat: null, lng: null, member: "", ...p })

describe("Instalaciones: readings", () => {
  it("passes inside the limits and within the tolerance of what's expected", () => {
    expect(DEFAULT_LIMITS).toEqual({ min: -24, max: -8, tolerance: 1.5 })
    expect(readingStatus(-20, -19, DEFAULT_LIMITS)).toBe("bien")
    expect(readingStatus(-20.5, -19, DEFAULT_LIMITS)).toBe("bien")
    expect(readingStatus(-21, -19, DEFAULT_LIMITS)).toBe("revisar")
    expect(readingStatus(-25, null, DEFAULT_LIMITS)).toBe("revisar")
    expect(readingStatus(-7, null, DEFAULT_LIMITS)).toBe("revisar")
    expect(readingStatus(-15, -19, DEFAULT_LIMITS)).toBe("bien")
    expect(readingStatus(null, -19, DEFAULT_LIMITS)).toBe("omitido")
  })

  it("reads what a meter shows, typed any common way", () => {
    expect(["-21.4", "−21,4", "21.4", "-21.43 dBm", "+3", "abc", "-60", "-21.456"].map(parseDbm)).toEqual([-21.4, -21.4, -21.4, -21.43, 3, null, null, null])
  })

  it("keeps the newest reading of each point that nothing replaces", () => {
    const a = r({ id: "r-000001", dbm: -26 })
    const b = r({ id: "r-000002", dbm: -20, replacesId: "r-000001", receivedAt: "2026-11-28T10:05:00Z" })
    const c = r({ id: "r-000003", output: 2, dbm: -19 })
    const m = current([b, a, c])
    expect([...m.values()].map((x) => x.id).sort()).toEqual(["r-000002", "r-000003"])
  })

  it("ignores bad limits", () => {
    expect(decodeLimits({ min: -10, max: -20 })).toEqual(DEFAULT_LIMITS)
    expect(decodeLimits({ min: -25, max: -7, tolerance: 2 })).toEqual({ min: -25, max: -7, tolerance: 2 })
  })
})

describe("Instalaciones: jobs", () => {
  const port = newPort({ id: "port-00001" })
  const tower = newTower({ id: "towr-00001" })
  const base = newNode({ id: "node-00001", ratio: 2, parent: { portId: port.id, nodeId: "", output: 1 } })
  const box = newNode({ id: "node-00002", kind: "caja", ratio: 4, place: { roomId: "", towerId: tower.id, floor: 2 }, parent: { portId: "", nodeId: base.id, output: 1 }, apartments: { 1: "201" } })
  const site = newSite({ id: "site-00001", rooms: [newRoom({ ports: [port] })], towers: [tower], optical: [base, box] })

  it("measures the apartment's box output and drop end, every output of a tower, or the new elements", () => {
    expect(jobPoints(newInstallation({ type: "departamento", towerId: tower.id, apartment: "201" }), site).map((p) => p.at)).toEqual(["salida", "extremo"])
    expect(jobPoints(newInstallation({ type: "torre", towerId: tower.id }), site).length).toBe(4)
    expect(jobPoints(newInstallation({ type: "capacidad", nodeIds: [base.id] }), site).length).toBe(2)
    expect(jobPoints(newInstallation(), undefined)).toEqual([])
  })

  it("decodes field by field", () => {
    const j = decodeInstallation({ id: "inst-00001", type: "x", installers: ["Ana", "Ana", 3, " Luis "], nodeIds: ["node-00001", "bad id", "node-00001"], date: "28/11/2026" })
    expect(j).toMatchObject({ type: "departamento", installers: ["Ana", "Luis"], nodeIds: ["node-00001"], date: "", status: "abierta" })
    expect(decodeInstallation(5)).toBeNull()
  })
})

describe("the técnico's share (owner 2026-12-01: installs only what admins assigned)", () => {
  it("assigned by name, accents and case aside", () => {
    const job = newInstallation({ installers: ["José Pérez", "Ana"] })
    expect(assignedTo(job, "jose perez")).toBe(true)
    expect(assignedTo(job, "Luis")).toBe(false)
    expect(assignedTo(job, "")).toBe(false)
  })
  it("a técnico's save changes the progress, never the assignment", () => {
    const cur = newInstallation({ siteId: "site-00001", apartment: "302", installers: ["Ana"], date: "2026-12-01", status: "abierta" })
    const next = { ...cur, siteId: "other", apartment: "999", installers: ["Ana", "Luis"], date: "2027-01-01", status: "terminada" as const, closedBy: "Ana", closedAt: "2026-12-01T12:00:00Z", notes: "listo", nodeIds: ["n1"] }
    expect(keepAssignment(next, cur)).toMatchObject({ siteId: "site-00001", apartment: "302", installers: ["Ana"], date: "2026-12-01", status: "terminada", closedBy: "Ana", notes: "listo", nodeIds: ["n1"] })
  })
  it("the building's network only, and only field elements added back", () => {
    const room = newRoom({ name: "Cuarto", carriers: [newRoomCarrier({ name: "Carrier", monthly: 5000 })], ports: [newPort({ port: "0/1/0" })] })
    const site = newSite({ name: "Torre", rentMonthly: 3500, keys: "Portería", towers: [newTower({ name: "A" })], rooms: [room] })
    const view = networkView(site)
    expect(view).toMatchObject({ name: "Torre", rentMonthly: null, keys: "" })
    expect(view.rooms[0]).toMatchObject({ name: "Cuarto", carriers: [] })
    expect(view.rooms[0].ports).toEqual(room.ports)
    const field = { ...newNode({ kind: "caja" }), origin: "diseño" as const, reviewed: true }
    const saved = keepSiteButFieldNodes({ ...view, name: "Cambiado", optical: [...view.optical, field] }, site)
    expect(saved).toMatchObject({ name: "Torre", rentMonthly: 3500, keys: "Portería" })
    expect(saved.optical.at(-1)).toMatchObject({ id: field.id, origin: "campo", reviewed: false })
  })
})
