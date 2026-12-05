/**
 * Órdenes de compra (owner, 2026-12-05: materials and tools, the full flow): solicitada → pedida → recibida, or
 * cancelada; "pagada" is read from its bill. Receiving one (receiveOrder) records everything at once:
 * - each material line: a "compra" movement into the chosen place (the warehouse or a building's room); an item tracked
 *   by serial (the ONT) takes the serials typed, one unit each;
 * - each tool line: the tool purchase option is marked bought into Herramientas (lib/toolbuys buyIntoTools) at the
 *   order's price and supplier;
 * - the bill in Cuentas por pagar (the order's total, due after the provider's credit days).
 * Synced as kind "ordenes".
 */
import type { Item } from "../materials/catalog"
import { newPayable, type PayCategory, type Payable } from "../finance/payables"
import { balanceOf } from "../finance/common"
import type { Provider } from "../providers/model"
import { BODEGA, applyToUnits, newMove, normSerial, type Move, type Unit } from "../stock/model"
import { newId } from "../survey/id"
import { buyIntoTools, type ToolBuy } from "../toolbuys/model"
import type { Tool } from "../tools/model"
import { mxDay } from "../mx-time"

export const ORDER_STAGES = ["solicitada", "pedida", "recibida", "cancelada"] as const
export type OrderStage = (typeof ORDER_STAGES)[number]
export type LineKind = "material" | "herramienta"

export type OrderLine = {
  id: string
  kind: LineKind
  /** The material (Item id) or the tool purchase option (ToolBuy id). */
  refId: string
  description: string
  qty: number
  /** MXN per piece with IVA, null = not known yet (needed to receive). */
  unitPrice: number | null
  /** Serials of a serialized material (the ONT), typed when it arrives. */
  serials: string[]
}

export type PurchaseOrder = {
  id: string
  supplierId: string
  supplier: string
  lines: OrderLine[]
  stage: OrderStage
  /** Where the materials go when it arrives (BODEGA or "s:<site id>"). */
  place: string
  orderedAt: string
  receivedAt: string
  /** The bill made when it arrived (Cuentas por pagar). */
  payableId: string
  notes: string
  by: string
  createdAt: string
  updatedAt: string
}

export const newLine = (p: Partial<OrderLine> = {}): OrderLine => ({ id: newId(), kind: "material", refId: "", description: "", qty: 1, unitPrice: null, serials: [], ...p })
export const newOrder = (p: Partial<PurchaseOrder> = {}): PurchaseOrder => ({
  id: newId(),
  supplierId: "",
  supplier: "",
  lines: [],
  stage: "solicitada",
  place: BODEGA,
  orderedAt: "",
  receivedAt: "",
  payableId: "",
  notes: "",
  by: "",
  createdAt: new Date().toISOString(),
  updatedAt: "",
  ...p,
})

const r2 = (x: number) => Math.round(x * 100) / 100
export const lineTotal = (l: OrderLine) => (l.unitPrice === null ? null : r2(l.unitPrice * l.qty))
export const orderTotal = (o: PurchaseOrder) => r2(o.lines.reduce((a, l) => a + (lineTotal(l) ?? 0), 0))
/** "OC-20261205-AB12": the day it was made and a piece of its id. */
export const orderLabel = (o: Pick<PurchaseOrder, "id" | "createdAt">) => `OC-${mxDay(o.createdAt).replace(/-/g, "")}-${o.id.replace(/[^A-Za-z0-9]/g, "").slice(0, 4).toUpperCase()}`

/** Paid: received, with its bill and nothing left on it. */
export function isPaid(o: PurchaseOrder, payables: Payable[]): boolean {
  const p = o.payableId ? payables.find((x) => x.id === o.payableId) : undefined
  return !!p && !p.cancelled && p.amount > 0 && balanceOf(p) <= 0.005
}

const plusDays = (d: string, n: number) => {
  const x = new Date(`${d}T12:00:00Z`)
  x.setUTCDate(x.getUTCDate() + n)
  return x.toISOString().slice(0, 10)
}

export type ReceiveInput = { items: Item[]; units: Unit[]; tools: Tool[]; toolBuys: ToolBuy[]; providers: Provider[] }
export type Received = { order: PurchaseOrder; moves: Move[]; units: Unit[]; tools: Tool[]; toolBuys: ToolBuy[]; payable: Payable }

/** What receiving an order records (see the header); errors when something is missing (nothing is recorded then). */
export function receiveOrder(o: PurchaseOrder, d: ReceiveInput, today: string, by: string): { ok: true; r: Received } | { ok: false; errors: string[] } {
  const errors: string[] = []
  if (o.stage === "recibida" || o.stage === "cancelada") errors.push("stage")
  if (!o.lines.length) errors.push("lines")
  const moves: Move[] = []
  const units: Unit[] = []
  const tools: Tool[] = []
  const toolBuys: ToolBuy[] = []
  for (const l of o.lines) {
    if (l.unitPrice === null) errors.push(`price:${l.id}`)
    if (l.kind === "material") {
      const it = d.items.find((x) => x.id === l.refId)
      if (!it) {
        errors.push(`item:${l.id}`)
        continue
      }
      const serials = l.serials.map(normSerial).filter(Boolean)
      if (it.serialized && (serials.length !== l.qty || new Set(serials).size !== serials.length)) errors.push(`serials:${l.id}`)
      // A serial already on record is a unit we have (or a client has): a new purchase can't be it.
      if (it.serialized && serials.some((x) => d.units.some((u) => normSerial(u.serial) === x))) errors.push(`serialExists:${l.id}`)
      const m = newMove({ kind: "compra", date: today, itemId: it.id, qty: it.serialized ? serials.length : l.qty, to: o.place || BODEGA, serials: it.serialized ? serials : [], batch: o.id, notes: orderLabel(o), by })
      moves.push(m)
      if (it.serialized) for (const u of applyToUnits([...d.units, ...units], m)) units.push(u)
    } else {
      const buy = d.toolBuys.find((x) => x.id === l.refId)
      if (!buy) {
        errors.push(`tool:${l.id}`)
        continue
      }
      const { tool, option } = buyIntoTools({ ...buy, quantity: l.qty }, [...tools, ...d.tools.filter((t) => !tools.some((x) => x.id === t.id))], today)
      tools.push({ ...tool, price: l.unitPrice ?? tool.price, supplierId: o.supplierId || tool.supplierId, supplier: o.supplierId ? "" : o.supplier || tool.supplier })
      toolBuys.push(option)
    }
  }
  if (errors.length) return { ok: false, errors }
  const provider = o.supplierId ? d.providers.find((p) => p.id === o.supplierId) : undefined
  const allTools = o.lines.every((l) => l.kind === "herramienta")
  const category: PayCategory = allTools ? "herramientas" : "materiales"
  const payable = newPayable({
    providerId: provider ? provider.id : "",
    payee: provider ? "" : o.supplier,
    category,
    concept: `${orderLabel(o)} · ${o.lines.map((l) => `${l.qty} × ${l.description}`).join(", ")}`.slice(0, 300),
    amount: orderTotal(o),
    issueDate: today,
    dueDate: plusDays(today, provider?.terms.creditDays ?? 0),
    by,
  })
  return { ok: true, r: { order: { ...o, stage: "recibida", receivedAt: today, payableId: payable.id }, moves, units, tools, toolBuys, payable } }
}

// ── Reading stored or synced values ─────────────────────────────────────────

const obj = (v: unknown) => (typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : null)
const s = (v: unknown, max: number) => (typeof v === "string" ? v.slice(0, max) : "")
const ref = (v: unknown) => (typeof v === "string" && /^[\w-]{1,64}$/.test(v) ? v : "")
const money = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= 1e8 ? r2(v) : null)

function decodeLine(v: unknown): OrderLine | null {
  const o = obj(v)
  if (!o) return null
  const qty = typeof o.qty === "number" && Number.isFinite(o.qty) && o.qty > 0 && o.qty <= 1e6 ? Math.round(o.qty * 1000) / 1000 : 1
  const serials = Array.isArray(o.serials) ? o.serials.filter((x): x is string => typeof x === "string").map((x) => x.slice(0, 64)).slice(0, 1000) : []
  return { id: ref(o.id) || newId(), kind: o.kind === "herramienta" ? "herramienta" : "material", refId: ref(o.refId), description: s(o.description, 200), qty, unitPrice: money(o.unitPrice), serials }
}

export function decodeOrder(v: unknown): PurchaseOrder | null {
  const o = obj(v)
  if (!o) return null
  const place = typeof o.place === "string" && (o.place === BODEGA || /^s:[\w-]{1,64}$/.test(o.place)) ? o.place : BODEGA
  return {
    id: ref(o.id) || newId(),
    supplierId: ref(o.supplierId),
    supplier: s(o.supplier, 160),
    lines: (Array.isArray(o.lines) ? o.lines : []).map(decodeLine).filter((x): x is OrderLine => x !== null).slice(0, 200),
    stage: (ORDER_STAGES as readonly unknown[]).includes(o.stage) ? (o.stage as OrderStage) : "solicitada",
    place,
    orderedAt: s(o.orderedAt, 10),
    receivedAt: s(o.receivedAt, 10),
    payableId: ref(o.payableId),
    notes: s(o.notes, 2000),
    by: s(o.by, 60),
    createdAt: s(o.createdAt, 40),
    updatedAt: s(o.updatedAt, 40),
  }
}
