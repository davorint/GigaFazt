import { describe, expect, it } from "vitest"
import { newFinPayment } from "../finance/common"
import { newItem } from "../materials/catalog"
import { newProvider } from "../providers/model"
import { newToolBuy } from "../toolbuys/model"
import { newTool } from "../tools/model"
import { decodeOrder, isPaid, newLine, newOrder, orderLabel, orderTotal, receiveOrder } from "./model"

const ont = newItem({ name: "ONT EG8145", serialized: true, price: 900 })
const drop = newItem({ name: "Cable drop", unit: "m" })
const prov = { ...newProvider("material", "Proveedor Uno"), terms: { ...newProvider("material", "x").terms, creditDays: 15 } }
const fusion = newToolBuy({ need: "Fusionadora", brand: "Signal Fire", model: "AI-9", category: "empalme" })
const order = () =>
  newOrder({
    supplierId: prov.id,
    createdAt: "2026-12-05T10:00:00Z",
    place: "s:site-a",
    lines: [
      newLine({ kind: "material", refId: ont.id, description: "ONT", qty: 2, unitPrice: 900, serials: ["hwtc 1", "HWTC2"] }),
      newLine({ kind: "material", refId: drop.id, description: "Drop", qty: 300, unitPrice: 2.5 }),
      newLine({ kind: "herramienta", refId: fusion.id, description: "Fusionadora", qty: 1, unitPrice: 12000 }),
    ],
  })
const input = { items: [ont, drop], units: [], tools: [newTool({ name: "Fusionadora", quantity: 0 })], toolBuys: [fusion], providers: [prov] }

describe("órdenes de compra", () => {
  it("receiving records stock (serials as units), the tool and the bill", () => {
    const o = order()
    expect(orderTotal(o)).toBe(1800 + 750 + 12000)
    const res = receiveOrder(o, input, "2026-12-05", "Ana")
    expect(res.ok).toBe(true)
    if (!res.ok) return
    const r = res.r
    expect(r.moves.map((m) => [m.kind, m.itemId, m.qty, m.to, m.serials])).toEqual([
      ["compra", ont.id, 2, "s:site-a", ["HWTC1", "HWTC2"]],
      ["compra", drop.id, 300, "s:site-a", []],
    ])
    expect(r.units.map((u) => [u.serial, u.state, u.place])).toEqual([
      ["HWTC1", "almacen", "s:site-a"],
      ["HWTC2", "almacen", "s:site-a"],
    ])
    expect(r.tools[0]).toMatchObject({ name: "Fusionadora", quantity: 1, price: 12000, supplierId: prov.id })
    expect(r.toolBuys[0]).toMatchObject({ status: "comprado", toolId: r.tools[0].id })
    expect(r.payable).toMatchObject({ providerId: prov.id, category: "materiales", amount: 14550, issueDate: "2026-12-05", dueDate: "2026-12-20" })
    expect(r.payable.concept.startsWith(orderLabel(o))).toBe(true)
    expect(r.order).toMatchObject({ stage: "recibida", receivedAt: "2026-12-05", payableId: r.payable.id })
    expect(isPaid(r.order, [r.payable])).toBe(false)
    expect(isPaid(r.order, [{ ...r.payable, payments: [newFinPayment({ date: "2026-12-10", amount: 14550 })] }])).toBe(true)
  })
  it("nothing is recorded when serials, prices or records are missing, or it was already received", () => {
    const o = order()
    const bad = { ...o, lines: [{ ...o.lines[0], serials: ["X1"] }, { ...o.lines[1], unitPrice: null }, { ...o.lines[2], refId: "gone" }] }
    const res = receiveOrder(bad, input, "2026-12-05", "Ana")
    expect(res.ok ? [] : res.errors.map((e) => e.split(":")[0])).toEqual(["serials", "price", "tool"])
    expect(receiveOrder({ ...o, stage: "recibida" }, input, "2026-12-05", "Ana").ok).toBe(false)
    // A serial already on record (an ONT at a client) is never pulled back by a purchase.
    const known = receiveOrder(o, { ...input, units: [{ id: "u1", itemId: ont.id, serial: "HWTC1", state: "cliente", place: "", clientId: "c", notes: "", updatedAt: "" }] }, "2026-12-05", "Ana")
    expect(known.ok ? [] : known.errors.map((e) => e.split(":")[0])).toEqual(["serialExists"])
  })
  it("decode keeps sane values", () => {
    const d = decodeOrder({ id: "abc123", stage: "robada", place: "s:../x", lines: [{ kind: "x", qty: -3, unitPrice: -1, serials: [5, "A"] }] })!
    expect(d).toMatchObject({ stage: "solicitada", place: "bodega" })
    expect(d.lines[0]).toMatchObject({ kind: "material", qty: 1, unitPrice: null, serials: ["A"] })
  })
})
