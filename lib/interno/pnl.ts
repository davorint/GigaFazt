/**
 * Estado de resultados (owner, 2026-12-05: income billed and collected side by side, profit on collected; expenses =
 * bills paid in Cuentas por pagar only, nothing estimated; amounts as recorded, IVA included; broken down by building).
 * Months are calendar months of the record's own date (payments, bill payments, receivable issue dates).
 */
import { adjustmentsOf, type Adjustment } from "../adjustments/model"
import type { Client } from "../clients/model"
import type { Payable, PayCategory } from "../finance/payables"
import type { Receivable } from "../finance/receivables"
import { monthCharge, type Payment } from "../payments/model"
import type { Site } from "../sites/model"

export type PnlMonth = {
  month: string
  /** Clients' months after adjustments + Cuentas por cobrar issued in the month (not cancelled). */
  billed: number
  /** Client payments + Cuentas por cobrar payments dated in the month. */
  collected: number
  /** Cuentas por pagar payments dated in the month. */
  expenses: number
  byCategory: Partial<Record<PayCategory, number>>
  /** collected − expenses. */
  profit: number
  /** profit ÷ collected (null when nothing was collected). */
  margin: number | null
}

const r2 = (x: number) => Math.round(x * 100) / 100
const inMonth = (d: string, m: string) => d.slice(0, 7) === m
const paidIn = (docs: { payments: { date: string; amount: number }[] }[], m: string) => docs.reduce((a, d) => a + d.payments.reduce((b, p) => b + (inMonth(p.date, m) ? p.amount : 0), 0), 0)

export function pnlMonths(months: string[], clients: Client[], payments: Payment[], adj: Adjustment[], receivables: Receivable[], payables: Payable[]): PnlMonth[] {
  return months.map((month) => {
    const billed = clients.reduce((a, c) => a + monthCharge(c, month, adjustmentsOf(adj, c.id)), 0) + receivables.reduce((a, x) => a + (!x.cancelled && inMonth(x.issueDate, month) ? x.amount : 0), 0)
    const collected = payments.reduce((a, p) => a + (inMonth(p.date, month) ? p.amount : 0), 0) + paidIn(receivables, month)
    const byCategory: Partial<Record<PayCategory, number>> = {}
    for (const b of payables) {
      const paid = paidIn([b], month)
      if (paid > 0) byCategory[b.category] = r2((byCategory[b.category] ?? 0) + paid)
    }
    const expenses = Object.values(byCategory).reduce((a, x) => a + (x ?? 0), 0)
    const profit = collected - expenses
    return { month, billed: r2(billed), collected: r2(collected), expenses: r2(expenses), byCategory, profit: r2(profit), margin: collected > 0 ? profit / collected : null }
  })
}

export type PnlSite = { id: string; name: string; billed: number; collected: number; expenses: number; profit: number }

/**
 * One month by building: each deployment's clients (billed, collected), Cuentas por cobrar of its clients, and the bills
 * tied to it; what has no building (a client without one, a bill with none, a receivable from a non-client) is
 * "General" (id ""). Least profitable first, General last.
 */
export function pnlSites(month: string, sites: Site[], clients: Client[], payments: Payment[], adj: Adjustment[], receivables: Receivable[], payables: Payable[]): PnlSite[] {
  const known = new Set(sites.map((s) => s.id))
  const siteOfClient = new Map(clients.map((c) => [c.id, known.has(c.siteId) ? c.siteId : ""]))
  const rows = new Map<string, PnlSite>([...sites.map((s) => [s.id, { id: s.id, name: s.name, billed: 0, collected: 0, expenses: 0, profit: 0 }] as const), ["", { id: "", name: "", billed: 0, collected: 0, expenses: 0, profit: 0 }]])
  const row = (id: string) => rows.get(known.has(id) ? id : "")!
  for (const c of clients) row(siteOfClient.get(c.id) ?? "").billed += monthCharge(c, month, adjustmentsOf(adj, c.id))
  for (const p of payments) if (inMonth(p.date, month)) row(siteOfClient.get(p.clientId) ?? "").collected += p.amount
  for (const x of receivables) {
    const r = row(x.clientId ? (siteOfClient.get(x.clientId) ?? "") : "")
    if (!x.cancelled && inMonth(x.issueDate, month)) r.billed += x.amount
    r.collected += paidIn([x], month)
  }
  for (const b of payables) row(b.siteId).expenses += paidIn([b], month)
  return [...rows.values()]
    .map((r) => ({ ...r, billed: r2(r.billed), collected: r2(r.collected), expenses: r2(r.expenses), profit: r2(r.collected - r.expenses) }))
    .filter((r) => r.id === "" || r.billed || r.collected || r.expenses)
    .sort((a, b) => (a.id === "" ? 1 : b.id === "" ? -1 : a.profit - b.profit))
}
