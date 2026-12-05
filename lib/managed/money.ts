/**
 * A managed network's money (owner, 2026-12-05: a custom fee per job; GigaFazt pays the carriers): what was charged
 * (Cuentas por cobrar linked to the site, by issue month), what came in (their payments, by payment day), what was paid
 * to the carriers (Cuentas por pagar linked to the site), and the margin on what came in. Amounts with IVA.
 */
import type { Payable } from "../finance/payables"
import { mxMonth } from "../mx-time"
import type { Receivable } from "../finance/receivables"

/** The last `n` months (YYYY-MM), newest first, counted from Mexico City's current month. */
export function lastMonths(n: number, now = Date.now()): string[] {
  const [y, m] = mxMonth(new Date(now).toISOString()).split("-").map(Number)
  return Array.from({ length: n }, (_, i) => {
    const d = new Date(Date.UTC(y, m - 1 - i, 1))
    return d.toISOString().slice(0, 7)
  })
}

export type SiteMonth = { month: string; billed: number; collected: number; carriersPaid: number; margin: number }

const round = (n: number) => Math.round(n * 100) / 100

export function siteMoney(siteId: string, receivables: Receivable[], payables: Payable[], months: string[]): SiteMonth[] {
  const rs = receivables.filter((r) => r.managedSiteId === siteId && !r.cancelled)
  const ps = payables.filter((p) => p.managedSiteId === siteId && !p.cancelled)
  return months.map((month) => {
    const billed = rs.filter((r) => r.issueDate.slice(0, 7) === month).reduce((a, r) => a + r.amount, 0)
    const collected = rs.flatMap((r) => r.payments).filter((p) => p.date.slice(0, 7) === month).reduce((a, p) => a + p.amount, 0)
    const carriersPaid = ps.flatMap((p) => p.payments).filter((p) => p.date.slice(0, 7) === month).reduce((a, p) => a + p.amount, 0)
    return { month, billed: round(billed), collected: round(collected), carriersPaid: round(carriersPaid), margin: round(collected - carriersPaid) }
  })
}
