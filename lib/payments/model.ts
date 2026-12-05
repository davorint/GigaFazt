/**
 * Payments (Clientes → Cobranza, owner 2026-11-18: "do 9"; billing stays manual, no Wisphub).
 *
 * A payment is what a client paid on a date (amount with IVA, method, reference). What each client owes comes from
 * its services; payments are applied to the oldest month first, so paying three months at once leaves the next two
 * covered and a partial payment leaves the rest owed.
 *
 * The rules (owner, 2026-11-19):
 * - Service is paid in advance: every month's invoice is cut on day 1 and is due that day, for everyone.
 * - The client has GRACE_DAYS (10) to pay it; after that the month is late and the service is cut (the MikroTik
 *   "Morosos" list).
 * - The installation month: installed on or before day FREE_AFTER_DAY (15), it is charged, due on the installation
 *   day; installed after the 15th, it's free and the first invoice is the next month's.
 * - A cancelled service keeps owing the months whose invoice (day 1) came before its cancellation date (one cancelled
 *   without a date, from before dates were kept, no longer counts). Each month is charged at the price the service had
 *   then (its price history), so a price change doesn't rewrite past months.
 */
import { adjustmentsOf, appliesIn, signed, type Adjustment } from "../adjustments/model"
import { onHold, priceAt, type Client, type Service } from "../clients/model"
import { newId } from "../survey/id"
import { csvCell } from "../csv"

export const PAYMENT_METHODS = ["efectivo", "transferencia", "deposito", "tarjeta", "otro"] as const
export type PaymentMethod = (typeof PAYMENT_METHODS)[number]

export type Payment = {
  id: string
  clientId: string
  /** YYYY-MM-DD. */
  date: string
  /** MXN with IVA. */
  amount: number
  method: PaymentMethod
  /** Transfer reference, receipt number… */
  reference: string
  notes: string
  by: string
  createdAt: string
  updatedAt: string
}

/** Days after the invoice is due before a month counts as late (and the service is cut). */
export const GRACE_DAYS = 10

/** The last day to pay a month due on `due` (owner: due on the 1st, the 10th is the last day; late on the 11th). */
export function payBy(due: string): string {
  if (!due) return ""
  const d = new Date(`${due}T12:00:00Z`)
  d.setUTCDate(d.getUTCDate() + GRACE_DAYS - 1)
  return d.toISOString().slice(0, 10)
}
/** Installed after this day of the month: that month is free. */
export const FREE_AFTER_DAY = 15
/** Days before the payment day when a month shows as coming due. */
export const SOON_DAYS = 5

export function newPayment(p: Partial<Payment> = {}): Payment {
  return { id: newId(), clientId: "", date: "", amount: 0, method: "efectivo", reference: "", notes: "", by: "", createdAt: new Date().toISOString(), updatedAt: "", ...p }
}

// ── Months ───────────────────────────────────────────────────────────────

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/
export const monthOf = (date: string) => date.slice(0, 7)
export const isMonth = (m: string) => MONTH.test(m)

export function addMonths(m: string, n: number): string {
  const [y, mo] = m.split("-").map(Number)
  const i = y * 12 + (mo - 1) + n
  return `${Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, "0")}`
}

/** Every month from `from` to `to`, both included (empty when `from` is after `to`). */
export function monthsBetween(from: string, to: string): string[] {
  const out: string[] = []
  for (let m = from; m <= to && out.length < 600; m = addMonths(m, 1)) out.push(m)
  return out
}

/** The invoice of a month is cut on day 1 and due that day (prepaid service). */
export const dueDate = (month: string) => `${month}-01`

/** A service's installation month is charged: installed on or before day FREE_AFTER_DAY. */
export const installMonthCharged = (start: string) => Number(start.slice(8, 10)) <= FREE_AFTER_DAY

const daysBetween = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 864e5)

// ── What a client owes ───────────────────────────────────────────────────

/** Monthly charge: active and suspended services with a price (cancelled ones and manual holds don't count). */
export const monthlyDue = (c: Client) => c.services.filter((s) => s.status !== "cancelado" && !s.hold).reduce((a, s) => a + (s.monthly ?? 0), 0)

/**
 * Whether a service is charged for a month: from its installation month when installed by the 15th (else from the next
 * month), and while not cancelled (or, cancelled, for months whose invoice came before the cancellation).
 */
export function chargedIn(s: Service, month: string): boolean {
  if (!priceAt(s, month)) return false
  if (s.start) {
    const first = monthOf(s.start)
    if (month < first || (month === first && !installMonthCharged(s.start))) return false
  }
  // On manual hold on the month's invoice day: not charged (a hold that starts later in the month still pays it).
  if (onHold(s, dueDate(month))) return false
  if (s.status !== "cancelado") return true
  return !!s.cancelledAt && dueDate(month) < s.cancelledAt
}

/** Months not charged because a service was on manual hold (for the client's history). */
export const pausedMonths = (c: Client, months: string[]) => months.filter((m) => c.services.some((s) => onHold(s, dueDate(m)) && priceAt(s, m)))

/** What a month costs: the services charged that month. */
export const chargeFor = (c: Client, month: string) => c.services.filter((s) => chargedIn(s, month)).reduce((a, s) => a + (priceAt(s, month) ?? 0), 0)

/**
 * When a month's invoice is due for a client: day 1, except a month whose only charges are services installed in it
 * (by the 15th): then the installation day (the client pays when it's installed, not before).
 */
export function monthDue(c: Client, month: string): string {
  const charged = c.services.filter((s) => chargedIn(s, month))
  const installs = charged.filter((s) => s.start && monthOf(s.start) === month).map((s) => s.start)
  return installs.length && installs.length === charged.length ? installs.sort()[0] : dueDate(month)
}

/**
 * The payments of each client, sorted by date, built once per list (the stores keep the same array until it changes):
 * a ledger for every client used to scan every payment, so 1,000 clients × 8,000 payments froze Cobranza for seconds
 * on each keystroke (review 2026-12-01).
 */
const grouped = new WeakMap<Payment[], Map<string, Payment[]>>()
export function paymentsOf(all: Payment[], clientId: string): Payment[] {
  let m = grouped.get(all)
  if (!m) {
    m = new Map()
    for (const p of all) {
      const l = m.get(p.clientId)
      if (l) l.push(p)
      else m.set(p.clientId, [p])
    }
    for (const l of m.values()) l.sort((a, b) => a.date.localeCompare(b.date))
    grouped.set(all, m)
  }
  return m.get(clientId) ?? []
}

export function billingStart(c: Client, payments: Payment[], today: string): string {
  if (isMonth(c.billingFrom)) return c.billingFrom
  const mine = paymentsOf(payments, c.id).filter((p) => p.date).map((p) => monthOf(p.date))
  let start = [monthOf(today), ...mine].sort()[0]
  const firstService = c.services.map((s) => s.start).filter(Boolean).sort()[0]
  if (firstService && monthOf(firstService) > start) start = monthOf(firstService)
  return start
}

export type PayStatus = "atrasado" | "por-vencer" | "al-corriente" | "sin-cobro"

export type MonthLine = { month: string; due: string; charge: number; paid: number; adjustments: Adjustment[] }

/** No adjustments (one array, so the ledger cache keeps working for callers that pass none). */
const NO_ADJ: Adjustment[] = []

/**
 * What a month costs a client after its adjustments (lib/adjustments): services − credits + charges, never below 0.
 * `mine` = this client's adjustments.
 */
export function monthCharge(c: Client, month: string, mine: Adjustment[]): number {
  const base = chargeFor(c, month)
  if (!mine.length) return base
  const delta = mine.filter((a) => appliesIn(a, month)).reduce((s, a) => s + signed(a), 0)
  return Math.max(0, Math.round((base + delta) * 100) / 100)
}

export type Ledger = {
  monthly: number
  start: string
  months: MonthLine[]
  paidTotal: number
  /** Unpaid amount of months whose payment day has come. */
  owed: number
  /** Months past their grace period and not fully paid. */
  lateMonths: string[]
  status: PayStatus
  /** Last month fully paid ("" when none). */
  coveredUntil: string
  /** Paid beyond the current month that doesn't make a whole month. */
  credit: number
  lastPayment: Payment | null
  /** The next payment day to watch: the oldest unpaid month's, else the first charged month after what's covered ("" = none). */
  nextDue: string
  /** Months of the ledger not charged because of a manual hold. */
  paused: string[]
  /**
   * What the next month to pay costs after its adjustments (Ajustes) and what's already paid toward it: the rest of a
   * month not yet due, else the first charged month after the covered ones less the credit. Amounts asked for "next
   * month" (portal, auto-pay, notices) use it, not `monthly` (the services' price, which ignores a standing discount).
   */
  nextCharge: number
}

/**
 * The client's months from its billing start to the current one, with the payments applied oldest month first, and
 * its status: late (a month past its payment day + grace is unpaid), coming due (this month unpaid, its payment day
 * within SOON_DAYS or within the grace), paid up, or nothing to charge (no priced service and nothing owed).
 */
/**
 * Each client's ledger, kept until the client, the payments list or the day changes (records are replaced, never
 * changed in place, when edited): pages ask for every client's ledger several times per render (totals, list, the
 * MikroTik list), which made Cobranza take most of a second per keystroke with 1,000 clients (review 2026-12-01).
 */
const ledgers = new WeakMap<Client, { all: Payment[]; adj: Adjustment[]; today: string; l: Ledger }>()
/** `adj`: every client's adjustments (Ajustes); each client's are picked out here. */
export function ledger(c: Client, all: Payment[], today: string, adj: Adjustment[] = NO_ADJ): Ledger {
  const hit = ledgers.get(c)
  if (hit && hit.all === all && hit.adj === adj && hit.today === today) return hit.l
  const l = computeLedger(c, all, today, adj)
  ledgers.set(c, { all, adj, today, l })
  return l
}

function computeLedger(c: Client, all: Payment[], today: string, adj: Adjustment[]): Ledger {
  const payments = paymentsOf(all, c.id)
  const mine = adjustmentsOf(adj, c.id)
  const monthly = monthlyDue(c)
  const start = billingStart(c, all, today)
  const current = monthOf(today)
  const paidTotal = payments.reduce((a, p) => a + p.amount, 0)
  let left = paidTotal
  const months: MonthLine[] = monthsBetween(start, current).map((month) => {
    const charge = monthCharge(c, month, mine)
    const paid = Math.min(left, charge)
    left -= paid
    return { month, due: monthDue(c, month), charge, paid, adjustments: mine.filter((a) => appliesIn(a, month)) }
  })
  let coveredUntil = ""
  for (const m of months) {
    if (m.charge - m.paid > 0.005) break
    if (m.charge > 0) coveredUntil = m.month
  }
  // Whole months paid ahead (at the charge each of those months will have).
  const allPaid = months.every((m) => m.charge - m.paid <= 0.005)
  let ahead = current
  if (allPaid)
    for (let i = 0; i < 120; i++) {
      ahead = addMonths(ahead, 1)
      const charge = monthCharge(c, ahead, mine)
      if (charge <= 0) {
        if (!c.services.some((s) => s.status !== "cancelado" && s.monthly)) break
        continue
      }
      if (left < charge - 0.005) break
      coveredUntil = ahead
      left -= charge
    }
  const unpaid = months.filter((m) => m.charge - m.paid > 0.005)
  const owed = unpaid.filter((m) => m.due <= today).reduce((a, m) => a + m.charge - m.paid, 0)
  // Due on day 1: the 10th is the last day to pay, the 11th it's late (10 days after the due date).
  const lateMonths = unpaid.filter((m) => daysBetween(m.due, today) >= GRACE_DAYS).map((m) => m.month)
  const thisMonth = unpaid.find((m) => m.month === current)
  const status: PayStatus = lateMonths.length
    ? "atrasado"
    : thisMonth && daysBetween(today, thisMonth.due) <= SOON_DAYS
      ? "por-vencer"
      : monthly <= 0 && owed <= 0
        ? "sin-cobro"
        : "al-corriente"
  // The next payment day: the oldest unpaid month's, else the first month after the covered ones that has a charge.
  let nextDue = unpaid[0]?.due ?? ""
  if (!nextDue && monthly > 0) {
    let m = coveredUntil && coveredUntil >= current ? addMonths(coveredUntil, 1) : addMonths(current, 1)
    for (let i = 0; i < 24 && chargeFor(c, m) <= 0; i++) m = addMonths(m, 1)
    if (chargeFor(c, m) > 0) nextDue = monthDue(c, m)
  }
  const credit = Math.max(0, left)
  const notDue = unpaid.find((m) => m.due > today)
  let nextCharge = notDue ? notDue.charge - notDue.paid : 0
  if (!notDue) {
    let m = coveredUntil && coveredUntil >= current ? addMonths(coveredUntil, 1) : addMonths(current, 1)
    for (let i = 0; i < 24 && monthCharge(c, m, mine) <= 0; i++) m = addMonths(m, 1)
    nextCharge = Math.max(0, monthCharge(c, m, mine) - credit)
  }
  nextCharge = Math.round(nextCharge * 100) / 100
  return { monthly, start, months, paidTotal, owed, lateMonths, status, coveredUntil, credit, lastPayment: payments.at(-1) ?? null, nextDue, paused: pausedMonths(c, months.map((x) => x.month)), nextCharge }
}

export type CollectionStats = { expected: number; collected: number; late: number; lateAmount: number; soon: number; payments: number }

/** This month: what the clients' services add up to, what was collected (payments dated this month), and who is late. */
export function collectionStats(clients: Client[], payments: Payment[], today: string, adj: Adjustment[] = NO_ADJ): CollectionStats {
  const month = monthOf(today)
  const ids = new Set(clients.map((c) => c.id))
  const thisMonth = payments.filter((p) => monthOf(p.date) === month && ids.has(p.clientId))
  let late = 0
  let lateAmount = 0
  let soon = 0
  for (const c of clients) {
    const l = ledger(c, payments, today, adj)
    if (l.status === "atrasado") {
      late++
      lateAmount += l.owed
    }
    if (l.status === "por-vencer") soon++
  }
  return { expected: clients.reduce((a, c) => a + monthCharge(c, month, adjustmentsOf(adj, c.id)), 0), collected: thisMonth.reduce((a, p) => a + p.amount, 0), late, lateAmount, soon, payments: thisMonth.length }
}

/**
 * Lines for the MikroTik "Morosos" script (/interno/equipos-telecom/mikrotik/scripts → Scripts de experto): "usuario,plan" for each internet
 * service with a PPPoE user of the late clients (the plan lets the script put the account back when it's paid). A
 * client with a payment promise still standing (its day is today or later) isn't cut, as in WispDavor → Cortes.
 */
export function morososLines(clients: Client[], payments: Payment[], today: string, adj: Adjustment[] = NO_ADJ): string {
  return clients
    .filter((c) => ledger(c, payments, today, adj).status === "atrasado" && !(c.promiseDate && c.promiseDate >= today))
    .flatMap((c) => c.services.filter((s) => s.type === "internet" && s.status !== "cancelado" && s.pppoeUser).map((s) => (s.plan ? `${s.pppoeUser},${s.plan}` : s.pppoeUser)))
    .join("\n")
}

/** Payments as CSV (Spanish headers, BOM so Excel reads accents). */
export function paymentsCsv(payments: Payment[], nameOf: (clientId: string) => string, methodLabel: (m: PaymentMethod) => string): string {
  const cell = csvCell
  const rows = [["Fecha", "Cliente", "Monto", "Forma de pago", "Referencia", "Notas", "Registró"]]
  for (const p of [...payments].sort((a, b) => b.date.localeCompare(a.date))) rows.push([p.date, nameOf(p.clientId), p.amount.toFixed(2), methodLabel(p.method), p.reference, p.notes, p.by])
  return "﻿" + rows.map((r) => r.map(cell).join(",")).join("\r\n")
}

// ── Reading stored values ────────────────────────────────────────────────

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v)
const str = (v: unknown, max: number) => (typeof v === "string" ? v.slice(0, max) : "")
const id = (v: unknown) => (typeof v === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(v) ? v : "")
const day = (v: unknown) => (typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v)) ? v : "")

export function decodePayment(v: unknown): Payment | null {
  if (!isObj(v)) return null
  const amount = typeof v.amount === "number" && Number.isFinite(v.amount) ? Math.min(Math.max(Math.round(v.amount * 100) / 100, 0), 1e7) : 0
  return {
    id: id(v.id) || newId(),
    clientId: id(v.clientId),
    date: day(v.date),
    amount,
    method: (PAYMENT_METHODS as readonly string[]).includes(v.method as string) ? (v.method as PaymentMethod) : "otro",
    reference: str(v.reference, 120),
    notes: str(v.notes, 500),
    by: str(v.by, 60),
    createdAt: typeof v.createdAt === "string" ? v.createdAt.slice(0, 40) : "",
    updatedAt: typeof v.updatedAt === "string" ? v.updatedAt.slice(0, 40) : "",
  }
}
