/**
 * Ajustes (owner, 2026-12-02; design docs/superpowers/specs/2026-12-02-adjustments-design.md): what an admin changes in a
 * client's month besides their services. A credit (descuento, falla) lowers the month, a cargo raises it; one month, a
 * range of months, or every month from one on ("sin-fin"). The ledger applies them (lib/payments/model.ts); they are
 * never payments (collected money doesn't include them). Admins only write them (lib/team/roles.ts).
 */
import { newId } from "../survey/id"

export const ADJ_KINDS = ["descuento", "falla", "cargo"] as const
export type AdjKind = (typeof ADJ_KINDS)[number]
/** `to` for "every month from `from` on". */
export const NO_END = "sin-fin"

export type Adjustment = {
  id: string
  clientId: string
  kind: AdjKind
  /** Pesos, always positive: the kind says whether it lowers or raises the month. */
  amount: number
  /** First month (YYYY-MM). */
  from: string
  /** Last month (YYYY-MM), "" = only `from`, NO_END = no end. */
  to: string
  /** Shown to the client (portal, receipt). */
  reason: string
  /** Internal only. */
  note: string
  /** Falla: days without service (what the amount was suggested from). */
  days: number | null
  by: string
  createdAt: string
  updatedAt: string
}

export function newAdjustment(p: Partial<Adjustment> = {}): Adjustment {
  return { id: newId(), clientId: "", kind: "descuento", amount: 0, from: "", to: "", reason: "", note: "", days: null, by: "", createdAt: new Date().toISOString(), updatedAt: "", ...p }
}

const isMonth = (v: unknown): v is string => typeof v === "string" && /^\d{4}-(0[1-9]|1[0-2])$/.test(v)
const str = (v: unknown, max: number) => (typeof v === "string" ? v.slice(0, max) : "")
const id = (v: unknown) => (typeof v === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(v) ? v : "")

/** A stored or received record, or null when it can't be one (no client, unknown kind, no positive amount, no month). */
export function decodeAdjustment(v: unknown): Adjustment | null {
  if (typeof v !== "object" || v === null || Array.isArray(v)) return null
  const o = v as Record<string, unknown>
  const kind = (ADJ_KINDS as readonly string[]).includes(o.kind as string) ? (o.kind as AdjKind) : null
  const amount = typeof o.amount === "number" && Number.isFinite(o.amount) ? Math.round(o.amount * 100) / 100 : 0
  const clientId = id(o.clientId)
  if (!kind || !clientId || amount <= 0 || amount > 1e6 || !isMonth(o.from)) return null
  const to = o.to === NO_END ? NO_END : isMonth(o.to) && o.to >= (o.from as string) ? o.to : ""
  const days = typeof o.days === "number" && Number.isInteger(o.days) && o.days > 0 && o.days <= 31 ? o.days : null
  return {
    id: id(o.id) || newId(),
    clientId,
    kind,
    amount,
    from: o.from as string,
    to,
    reason: str(o.reason, 120),
    note: str(o.note, 500),
    days: kind === "falla" ? days : null,
    by: str(o.by, 60),
    createdAt: str(o.createdAt, 40),
    updatedAt: str(o.updatedAt, 40),
  }
}

/** Whether it changes this month (YYYY-MM). */
export const appliesIn = (a: Adjustment, month: string) => month >= a.from && (a.to === NO_END || month <= (a.to || a.from))

/** + raises the month (cargo), − lowers it (descuento, falla). */
export const signed = (a: Adjustment) => (a.kind === "cargo" ? a.amount : -a.amount)

/** Falla: the month's price ÷ 30 × days without service, to the peso. */
export const outageAmount = (monthly: number, days: number) => (days > 0 && monthly > 0 ? Math.min(monthly, Math.round((monthly / 30) * days)) : 0)

/** Each client's adjustments, grouped once per list (like payments: the stores keep the same array until it changes). */
const grouped = new WeakMap<Adjustment[], Map<string, Adjustment[]>>()
export function adjustmentsOf(all: Adjustment[], clientId: string): Adjustment[] {
  let m = grouped.get(all)
  if (!m) {
    m = new Map()
    for (const a of all) {
      const l = m.get(a.clientId)
      if (l) l.push(a)
      else m.set(a.clientId, [a])
    }
    grouped.set(all, m)
  }
  return m.get(clientId) ?? []
}
