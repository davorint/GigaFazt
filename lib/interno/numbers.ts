/**
 * The business numbers month by month (/interno/admin/numeros, owner 2026-11-19), from the same records the other
 * sections sync: what was collected and what the services charged, new and cancelled services, active clients, revenue
 * per client, the reports, and the profit of each location.
 *
 * - Expected: what the clients' services charge that month (payments/model chargeFor: from the month after the start,
 *   cancelled ones until their cancellation, each month at its price).
 * - Collected: payments dated that month (a payment covers any month; this is cash in).
 * - Active clients: with a service started before the month ended and not cancelled before it (cancellations without a
 *   date count from the start of the records, as Cobranza does).
 */
import { DROP_DB } from "../wispdavor/red"
import type { Client } from "../clients/model"
import { addMonths, monthCharge, ledger, monthOf, type Payment } from "../payments/model"
import { hoursToSolve, type Report } from "../reports/model"
import { siteCost, siteLabel, linksCost, siteProfit, unpricedLinks, type Site } from "../sites/model"
import { clientStatus, lightDrop, monthlyTotal, type CancelReason } from "../clients/model"
import { lightStatus } from "../clients/optics"
import type { Adjustment } from "@/lib/adjustments/model"
import { adjustmentsOf } from "@/lib/adjustments/model"
import { mxMonth } from "../mx-time"

export type MonthNumbers = {
  month: string
  expected: number
  collected: number
  /** collected / expected (null when nothing was expected). */
  rate: number | null
  newServices: number
  cancelled: number
  /** Clients with a live service at the end of last month and none at the end of this one (they left). */
  lost: number
  activeClients: number
  /** expected / active clients (null without active clients). */
  arpu: number | null
  reportsOpened: number
  reportsResolved: number
  /** Average hours to solve the reports resolved that month. */
  avgHours: number | null
}

/** The last `n` months up to `current` (yyyy-mm), oldest first. */
export const lastMonths = (current: string, n: number) => Array.from({ length: n }, (_, i) => addMonths(current, i - n + 1))

/** Whether a client had a live service at the end of a month. */
export function activeAt(c: Client, month: string): boolean {
  const end = `${month}-31`
  return c.services.some((s) => (!s.start || s.start <= end) && (s.status !== "cancelado" || (!!s.cancelledAt && s.cancelledAt > end)))
}

export function monthNumbers(clients: Client[], payments: Payment[], reports: Report[], months: string[], adj: Adjustment[] = []): MonthNumbers[] {
  return months.map((month) => {
    // Billed: services after their adjustments (credits and charges); collected stays the money received.
    const expected = clients.reduce((a, c) => a + monthCharge(c, month, adjustmentsOf(adj, c.id)), 0)
    const collected = payments.filter((p) => monthOf(p.date) === month).reduce((a, p) => a + p.amount, 0)
    const services = clients.flatMap((c) => c.services)
    const activeClients = clients.filter((c) => activeAt(c, month)).length
    const lost = clients.filter((c) => activeAt(c, addMonths(month, -1)) && !activeAt(c, month)).length
    const resolved = reports.filter((r) => r.status === "resuelto" && mxMonth(r.resolvedAt) === month)
    const hours = resolved.map(hoursToSolve).filter((h): h is number => h !== null)
    return {
      month,
      expected: Math.round(expected * 100) / 100,
      collected: Math.round(collected * 100) / 100,
      rate: expected > 0 ? collected / expected : null,
      newServices: services.filter((s) => s.start.slice(0, 7) === month).length,
      cancelled: services.filter((s) => s.status === "cancelado" && s.cancelledAt.slice(0, 7) === month).length,
      lost,
      activeClients,
      arpu: activeClients ? expected / activeClients : null,
      reportsOpened: reports.filter((r) => mxMonth(r.createdAt) === month).length,
      reportsResolved: resolved.length,
      avgHours: hours.length ? hours.reduce((a, b) => a + b, 0) / hours.length : null,
    }
  })
}

export type SiteNumbers = {
  id: string
  name: string
  clients: number
  /** Clients with an active service, the building's apartments, and active ÷ apartments (null without apartments). */
  active: number
  apartments: number
  penetration: number | null
  income: number
  building: number
  links: number
  profit: number
  unpricedLinks: number
}

/**
 * Each location's month today: its clients' active services against the building and its internet links, and its
 * penetration (clients with an active service ÷ apartments). Least profitable first.
 */
export function siteNumbers(sites: Site[], clients: Client[]): SiteNumbers[] {
  return sites
    .map((s) => {
      const mine = clients.filter((c) => c.siteId === s.id)
      const income = mine.reduce((a, c) => a + monthlyTotal(c), 0)
      const active = mine.filter((c) => clientStatus(c) === "activo").length
      const apartments = s.towers.reduce((a, t) => a + (t.apartments ?? 0), 0)
      return { id: s.id, name: siteLabel(s), clients: mine.length, active, apartments, penetration: apartments ? active / apartments : null, income, building: siteCost(s), links: linksCost(s), profit: siteProfit(s, income), unpricedLinks: unpricedLinks(s) }
    })
    .sort((a, b) => a.profit - b.profit)
}

// ── Churn ───────────────────────────────────────────────────────────────────

/**
 * Churn: clients who left this month ÷ clients active at the end of the month before (null without any). Clients, not
 * services: one who drops internet and TV together is one client lost.
 */
export function churnRate(rows: MonthNumbers[], i: number): number | null {
  const before = rows[i - 1]?.activeClients ?? 0
  return before ? rows[i].lost / before : null
}

/**
 * Why clients cancelled in the given months, most common first ("" = not recorded): once per client and month (services
 * cancelled together count once, with the first reason written down).
 */
export function cancelReasons(clients: Client[], months: string[]): { reason: CancelReason; n: number }[] {
  const count = new Map<CancelReason, number>()
  for (const c of clients) {
    const byMonth = new Map<string, CancelReason>()
    for (const s of c.services) {
      const m = s.cancelledAt.slice(0, 7)
      if (s.status !== "cancelado" || !months.includes(m)) continue
      if (!byMonth.get(m)) byMonth.set(m, s.cancelReason)
    }
    for (const r of byMonth.values()) count.set(r, (count.get(r) ?? 0) + 1)
  }
  return [...count].map(([reason, n]) => ({ reason, n })).sort((a, b) => b.n - a.n)
}

// ── Clients at risk ─────────────────────────────────────────────────────────

export type RiskReason = "atrasado" | "promesa" | "reportes" | "luz"
export type AtRisk = { client: Client; reasons: RiskReason[]; owed: number }

/** Reports in this many days that make a client "with repeated problems". */
const REPORT_DAYS = 60
const REPORTS_FOR_RISK = 2

/**
 * Clients with an active service who may leave (owner, 2026-11-19), to call before they cancel: late on a payment, a
 * payment promise past its date, REPORTS_FOR_RISK or more reports in REPORT_DAYS days, or weak or falling light (below
 * the ONT's margin, or 2 dB or more lost since the first reading). Most reasons first, then the most owed.
 */
export function clientsAtRisk(clients: Client[], payments: Payment[], reports: Report[], today: string, adj: Adjustment[] = []): AtRisk[] {
  const since = Date.parse(`${today}T00:00:00Z`) - REPORT_DAYS * 864e5
  const out: AtRisk[] = []
  for (const c of clients) {
    if (clientStatus(c) !== "activo") continue
    const l = ledger(c, payments, today, adj)
    const reasons: RiskReason[] = []
    if (l.status === "atrasado") reasons.push("atrasado")
    if (c.promiseDate && c.promiseDate < today && l.owed > 0) reasons.push("promesa")
    if (reports.filter((r) => r.clientId === c.id && r.status !== "descartado" && Date.parse(r.createdAt) >= since).length >= REPORTS_FOR_RISK) reasons.push("reportes")
    const net = c.services.filter((s) => s.type === "internet" && s.status === "activo")
    if (net.some((s) => lightStatus(s.rxDbm) === "baja" || (lightDrop(s) ?? 0) >= DROP_DB)) reasons.push("luz")
    if (reasons.length) out.push({ client: c, reasons, owed: l.owed })
  }
  return out.sort((a, b) => b.reasons.length - a.reasons.length || b.owed - a.owed)
}
