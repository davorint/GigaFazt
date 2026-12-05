import { describe, expect, it } from "vitest"
import { newAdjustment } from "../adjustments/model"
import { decodeClient, type Client } from "../clients/model"
import { newFinPayment } from "../finance/common"
import { newPayable } from "../finance/payables"
import { newReceivable } from "../finance/receivables"
import type { Payment } from "../payments/model"
import { decodeSite, type Site } from "../sites/model"
import { pnlMonths, pnlSites } from "./pnl"

const A = "11111111-1111-4111-8111-111111111111"
const B = "22222222-2222-4222-8222-222222222222"
const client = (id: string, siteId: string): Client =>
  decodeClient({ id, kind: "residencial", name: id, siteId, billingFrom: "2026-10", services: [{ id: `s-${id}`, plan: "500M", monthly: 496, start: "2026-09-01", status: "activo" }], createdAt: "", updatedAt: "" })!
const site = (id: string, name: string): Site => decodeSite({ id, name, createdAt: "", updatedAt: "" })!
const pay = (clientId: string, date: string, amount: number): Payment => ({ id: `p-${clientId}-${date}`, clientId, date, amount, method: "efectivo", reference: "", notes: "", by: "", createdAt: "", updatedAt: "" })

const sites = [site("site-a", "Torre A"), site("site-b", "Torre B")]
const clients = [client(A, "site-a"), client(B, "site-b")]
const payments = [pay(A, "2026-11-03", 496), pay(B, "2026-11-12", 496), pay(B, "2026-10-05", 496)]
const adj = [newAdjustment({ clientId: B, kind: "falla", amount: 96, from: "2026-11", reason: "Falla" })]
const receivables = [newReceivable({ clientId: A, amount: 1160, issueDate: "2026-11-20", payments: [newFinPayment({ date: "2026-11-25", amount: 500 })] }), newReceivable({ payer: "Otra empresa", amount: 100, issueDate: "2026-11-02", cancelled: true })]
const payables = [
  newPayable({ category: "enlace", siteId: "site-a", amount: 3000, payments: [newFinPayment({ date: "2026-11-05", amount: 3000 })] }),
  newPayable({ category: "renta", siteId: "site-b", amount: 200, payments: [newFinPayment({ date: "2026-11-01", amount: 200 }), newFinPayment({ date: "2026-12-01", amount: 50 })] }),
  newPayable({ category: "nomina", amount: 800, payments: [newFinPayment({ date: "2026-11-30", amount: 800 })] }),
]

describe("estado de resultados", () => {
  it("billed after adjustments + receivables issued; collected; bills paid by category; profit on collected", () => {
    const [nov] = pnlMonths(["2026-11"], clients, payments, adj, receivables, payables)
    expect(nov.billed).toBe(496 + 400 + 1160)
    expect(nov.collected).toBe(496 + 496 + 500)
    expect(nov.byCategory).toEqual({ enlace: 3000, renta: 200, nomina: 800 })
    expect(nov.expenses).toBe(4000)
    expect(nov.profit).toBe(1492 - 4000)
    expect(nov.margin).toBeCloseTo((1492 - 4000) / 1492)
    expect(pnlMonths(["2026-01"], [], [], [], [], [])[0].margin).toBeNull()
  })
  it("by building, General last for what has none", () => {
    const rows = pnlSites("2026-11", sites, clients, payments, adj, receivables, payables)
    expect(rows.map((r) => [r.name, r.billed, r.collected, r.expenses, r.profit])).toEqual([
      ["Torre A", 496 + 1160, 496 + 500, 3000, 996 - 3000],
      ["Torre B", 400, 496, 200, 296],
      ["", 0, 0, 800, -800],
    ])
    // Nothing without a building: no empty "General" row.
    expect(pnlSites("2026-11", sites, clients, payments, adj, receivables, payables.slice(0, 2)).some((r) => r.id === "")).toBe(false)
  })
})
