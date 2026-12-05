import { describe, expect, it } from "vitest"
import { decodeClient, type Client } from "../clients/model"
import { ledger, type Payment } from "../payments/model"
import { appliesIn, decodeAdjustment, newAdjustment, outageAmount, type Adjustment } from "./model"

const CID = "7d3f2c1a-9b4e-4f6a-8c2d-1e5b7a9c3f01"
const client = (over: Partial<Client> = {}): Client =>
  decodeClient({
    id: CID,
    kind: "residencial",
    name: "Ana",
    billingFrom: "2026-10",
    services: [{ id: "s1", plan: "500M", monthly: 496, start: "2026-09-01", status: "activo" }],
    createdAt: "",
    updatedAt: "",
    ...over,
  })!
const pay = (date: string, amount: number): Payment => ({ id: `p${date}`, clientId: CID, date, amount, method: "efectivo", reference: "", notes: "", by: "", createdAt: "", updatedAt: "" })
const adj = (p: Partial<Adjustment>): Adjustment => newAdjustment({ clientId: CID, kind: "falla", amount: 50, from: "2026-11", to: "", reason: "Falla", ...p })

describe("adjustments: the record", () => {
  it("applies in its month, its range, or from its month on", () => {
    expect(appliesIn(adj({}), "2026-11")).toBe(true)
    expect(appliesIn(adj({}), "2026-12")).toBe(false)
    expect(appliesIn(adj({ to: "2027-01" }), "2026-12")).toBe(true)
    expect(appliesIn(adj({ to: "2027-01" }), "2027-02")).toBe(false)
    expect(appliesIn(adj({ to: "sin-fin" }), "2030-05")).toBe(true)
    expect(appliesIn(adj({ to: "sin-fin" }), "2026-10")).toBe(false)
  })
  it("decodes only sane records", () => {
    expect(decodeAdjustment({ id: "a", clientId: "c1", kind: "regalo", amount: 10, from: "2026-11" })).toBeNull()
    expect(decodeAdjustment({ id: "a", clientId: "c1", kind: "cargo", amount: -10, from: "2026-11" })).toBeNull()
    expect(decodeAdjustment({ id: "a", clientId: "c1", kind: "cargo", amount: 10, from: "nov" })).toBeNull()
    expect(decodeAdjustment({ id: "a", clientId: "c1", kind: "cargo", amount: 150, from: "2026-11", reason: "ONT nueva" })).toMatchObject({ kind: "cargo", amount: 150, to: "" })
  })
  it("outage days suggest monthly ÷ 30 × days, to the peso", () => {
    expect(outageAmount(496, 3)).toBe(50)
    expect(outageAmount(596, 30)).toBe(596)
    expect(outageAmount(496, 0)).toBe(0)
  })
})

describe("adjustments in the balance", () => {
  const today = "2026-12-05"
  it("a credit lowers that month's charge and what's owed", () => {
    const l = ledger(client(), [pay("2026-10-02", 496), pay("2026-11-02", 496)], today, [adj({ from: "2026-12", amount: 100 })])
    const dec = l.months.find((m) => m.month === "2026-12")!
    expect(dec.charge).toBe(396)
    expect(dec.adjustments).toHaveLength(1)
    expect(l.owed).toBe(396)
  })
  it("a charge raises it, even in a month with no service", () => {
    const l = ledger(client(), [pay("2026-10-02", 496), pay("2026-11-02", 496), pay("2026-12-02", 496)], today, [adj({ kind: "cargo", from: "2026-12", amount: 150 })])
    expect(l.months.find((m) => m.month === "2026-12")!.charge).toBe(646)
    expect(l.owed).toBe(150)
    const none = client({ services: [] })
    const l2 = ledger(none, [], today, [adj({ kind: "cargo", from: "2026-12", amount: 150 })])
    expect(l2.months.find((m) => m.month === "2026-12")!.charge).toBe(150)
  })
  it("a credit bigger than the month makes it 0, never negative, and doesn't touch the next", () => {
    const l = ledger(client(), [pay("2026-10-02", 496)], today, [adj({ from: "2026-11", amount: 900 })])
    expect(l.months.find((m) => m.month === "2026-11")!.charge).toBe(0)
    expect(l.months.find((m) => m.month === "2026-12")!.charge).toBe(496)
  })
  it("a range discount applies every month in it", () => {
    const l = ledger(client(), [], today, [adj({ kind: "descuento", from: "2026-10", to: "2026-11", amount: 96 })])
    expect(l.months.map((m) => m.charge)).toEqual([400, 400, 496])
  })
  it("a credit that covers what was missing takes the client out of late", () => {
    const owing = ledger(client(), [pay("2026-10-02", 496), pay("2026-11-02", 446)], "2026-11-20", [])
    expect(owing.status).toBe("atrasado")
    const fixed = ledger(client(), [pay("2026-10-02", 496), pay("2026-11-02", 446)], "2026-11-20", [adj({ from: "2026-11", amount: 50 })])
    expect(fixed.status).not.toBe("atrasado")
  })
  it("other clients' adjustments don't count", () => {
    const l = ledger(client(), [pay("2026-10-02", 496), pay("2026-11-02", 496)], today, [adj({ clientId: "otro", from: "2026-12", amount: 100 })])
    expect(l.months.find((m) => m.month === "2026-12")!.charge).toBe(496)
  })
  it("a new adjustments list gives a new balance (no stale cache)", () => {
    const c = client()
    const ps = [pay("2026-10-02", 496), pay("2026-11-02", 496)]
    expect(ledger(c, ps, today, []).owed).toBe(496)
    expect(ledger(c, ps, today, [adj({ from: "2026-12", amount: 96 })]).owed).toBe(400)
  })
})

describe("adjustments: the next amount to pay", () => {
  it("a paid-up client with a standing discount is asked for the discounted month, less what's already ahead", () => {
    const c = client()
    const paid = [pay("2026-10-02", 496), pay("2026-11-02", 496), pay("2026-12-02", 446)]
    const disc = [adj({ kind: "descuento", amount: 50, from: "2026-12", to: "sin-fin", reason: "Vecino" })]
    expect(ledger(c, paid, "2026-12-15", disc).nextCharge).toBe(446)
    expect(ledger(c, [...paid, pay("2026-12-14", 100)], "2026-12-15", disc).nextCharge).toBe(346)
    // An outage credit already given for next month lowers it too.
    expect(ledger(c, paid, "2026-12-15", [...disc, adj({ amount: 50, from: "2027-01" })]).nextCharge).toBe(396)
  })
  it("with a month not yet due, that month's rest", () => {
    const c = client({ billingFrom: "2026-12" })
    expect(ledger(c, [], "2026-11-30", []).nextCharge).toBe(496)
  })
})
