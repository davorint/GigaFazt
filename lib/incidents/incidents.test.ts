import { describe, expect, it } from "vitest"
import { decodeClient, type Client } from "../clients/model"
import { affected, availability, creditFor, credited, creditNote, decodeInput, hits, hoursOf, planned, type Incident } from "./model"

const client = (id: string, over: Partial<Client> = {}): Client =>
  decodeClient({ id, kind: "residencial", name: id, siteId: "site-a", towerId: "tower-1", billingFrom: "2026-10", services: [{ id: `s-${id}`, plan: "500M", monthly: 496, start: "2026-09-01", status: "activo" }], createdAt: "", updatedAt: "", ...over })!
const A = "11111111-1111-4111-8111-111111111111"
const B = "22222222-2222-4222-8222-222222222222"
const C = "33333333-3333-4333-8333-333333333333"
const inc = (p: Partial<Incident> = {}): Incident => ({
  id: "7",
  routerId: "",
  siteId: "site-a",
  kind: "manual",
  startedAt: "2026-12-01T10:00:00.000Z",
  endedAt: "2026-12-01T16:00:00.000Z",
  cause: "fibra",
  note: "",
  ticket: "",
  scope: "sitio",
  towerIds: [],
  clientIds: [],
  detail: "",
  createdBy: "",
  updatedBy: "",
  updatedAt: "",
  creditedAt: "",
  creditedBy: "",
  creditedCount: 0,
  ...p,
})

describe("incidentes: input", () => {
  it("keeps valid fields and refuses bad ones", () => {
    expect(decodeInput({ cause: "fibra", note: "  corte en poste  ", scope: "torres", towerIds: ["tower-1", "tower-1", 5] })).toEqual({ cause: "fibra", note: "corte en poste", scope: "torres", towerIds: ["tower-1"] })
    expect(decodeInput({ cause: "lluvia" })).toBeNull()
    expect(decodeInput({ startedAt: "ayer" })).toBeNull()
    expect(decodeInput({ startedAt: "2026-12-02T10:00:00Z", endedAt: "2026-12-01T10:00:00Z" })).toBeNull()
    expect(decodeInput({ endedAt: "" })).toEqual({ endedAt: "" })
    expect(decodeInput({ siteId: "../x" })).toBeNull()
  })
})

describe("incidentes: who it hit", () => {
  const clients = [client(A), client(B, { towerId: "tower-2" }), client(C, { siteId: "site-b" })]
  it("the deployment, a tower, or picked clients; only live services", () => {
    expect(affected(inc(), clients, "2026-12-01").map((c) => c.id)).toEqual([A, B])
    expect(affected(inc({ scope: "torres", towerIds: ["tower-2"] }), clients, "2026-12-01").map((c) => c.id)).toEqual([B])
    expect(affected(inc({ scope: "clientes", clientIds: [C] }), clients, "2026-12-01").map((c) => c.id)).toEqual([C])
    expect(affected(inc({ cause: "sin-falla" }), clients, "2026-12-01")).toEqual([])
    const later = client("44444444-4444-4444-8444-444444444444", { services: [{ id: "s4", plan: "500M", monthly: 496, start: "2026-12-05", status: "activo" }] } as Partial<Client>)
    expect(affected(inc(), [later], "2026-12-01")).toEqual([])
    expect(hits(inc({ scope: "torres", towerIds: ["tower-1"] }), client(A))).toBe(true)
  })
})

describe("incidentes: credits", () => {
  it("days at each client's price, or a fixed amount; one per client", () => {
    expect(creditFor(client(A), "2026-12", { days: 3 })).toBe(50)
    expect(creditFor(client(A), "2026-12", { amount: 99.999 })).toBe(100)
    const adj = [{ clientId: A, note: creditNote("7") }, { clientId: B, note: "otra" }] as never
    expect([...credited(adj, "7")]).toEqual([A])
  })
})

describe("incidentes: availability", () => {
  const from = Date.parse("2026-12-01T00:00:00Z")
  const to = Date.parse("2026-12-02T00:00:00Z")
  it("whole-deployment time down, overlaps counted once; partial apart; false alarms left out", () => {
    const list = [
      inc(),
      inc({ id: "8", startedAt: "2026-12-01T14:00:00.000Z", endedAt: "2026-12-01T18:00:00.000Z" }),
      inc({ id: "9", scope: "torres", towerIds: ["tower-1"], startedAt: "2026-12-01T20:00:00.000Z", endedAt: "2026-12-01T22:00:00.000Z" }),
      inc({ id: "10", cause: "sin-falla", startedAt: "2026-12-01T00:00:00.000Z", endedAt: "2026-12-01T09:00:00.000Z" }),
      inc({ id: "11", siteId: "site-b" }),
    ]
    const a = availability(list, "site-a", from, to)
    expect(a.downHours).toBe(8)
    expect(a.partialHours).toBe(2)
    expect(a.ratio).toBeCloseTo(1 - 8 / 24)
    expect(a.count).toBe(3)
    // Open: until the window's end.
    expect(availability([inc({ endedAt: "" })], "site-a", from, to).downHours).toBe(14)
  })
  it("hours and planned", () => {
    expect(hoursOf(inc(), "2026-12-05T00:00:00.000Z")).toBe(6)
    expect(planned(inc({ cause: "mantenimiento", startedAt: "2026-12-09T05:00:00.000Z" }), "2026-12-05T00:00:00.000Z")).toBe(true)
    expect(planned(inc({ cause: "mantenimiento" }), "2026-12-05T00:00:00.000Z")).toBe(false)
  })
})
