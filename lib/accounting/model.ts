/**
 * The accountant's monthly file (owner, 2026-12-05: sheets "Facturas emitidas" and "Gastos pagados", totals only, a
 * download button). Facturas: the CFDIs issued through Facturama (portal and Cobranza) created or cancelled in the month,
 * plus Cuentas por cobrar with a folio fiscal issued in the month. Gastos: every payment in the month of Cuentas por
 * pagar, with its invoice's UUID, PUE/PPD and complemento; a payment without a UUID is flagged. Dates are Mexico City's.
 */
import type { Payable } from "../finance/payables"
import type { Receivable } from "../finance/receivables"
import type { Cell, Sheet } from "./xlsx"

/** A row of `cfdis` (lib/db/schema.ts) with its client's name. */
export type IssuedCfdi = { uuid: string; serie: string; folio: string; total: number; receiverRfc: string; status: string; createdAt: string; cancelledAt: string; clientName: string }

/** YYYY-MM-DD of an instant in Mexico City. */
export const mxDay = (iso: string) => (iso ? new Intl.DateTimeFormat("en-CA", { timeZone: "America/Mexico_City" }).format(new Date(iso)) : "")
const inMonth = (day: string, month: string) => day.slice(0, 7) === month
const round2 = (x: number) => Math.round(x * 100) / 100

export const INVOICE_HEAD = ["Fecha", "Origen", "Serie", "Folio", "UUID", "RFC receptor", "Cliente", "Concepto", "Método", "Total", "Estado", "Cancelada el"]
export const EXPENSE_HEAD = ["Fecha de pago", "Proveedor", "RFC", "Concepto", "Categoría", "Despliegue", "Forma de pago", "Referencia", "Pagado", "Total de la factura", "UUID", "Método", "Complemento de pago", "Nota"]

export function invoiceSheet(month: string, cfdis: IssuedCfdi[], receivables: Receivable[], names: { client: (id: string) => string; rfc: (id: string) => string }): Sheet {
  const rows: { day: string; cells: Cell[]; total: number }[] = []
  for (const c of cfdis) {
    const day = mxDay(c.createdAt)
    const cancelledDay = mxDay(c.cancelledAt)
    const cancelled = c.status === "cancelled" || !!c.cancelledAt
    if (!inMonth(day, month) && !(cancelled && inMonth(cancelledDay, month))) continue
    rows.push({ day, total: cancelled ? 0 : c.total, cells: [day, "Facturama (portal / Cobranza)", c.serie, c.folio, c.uuid, c.receiverRfc, c.clientName, "", "", round2(c.total), cancelled ? "Cancelada" : "Vigente", cancelledDay] })
  }
  for (const r of receivables) {
    if (!r.cfdi.uuid || !inMonth(r.issueDate, month)) continue
    const name = r.clientId ? names.client(r.clientId) || r.payer : r.payer
    rows.push({ day: r.issueDate, total: r.cancelled ? 0 : r.amount, cells: [r.issueDate, "Cuentas por cobrar", "", "", r.cfdi.uuid, r.clientId ? names.rfc(r.clientId) : "", name, r.concept, r.cfdi.method, round2(r.amount), r.cancelled ? "Cancelada" : "Vigente", ""] })
  }
  rows.sort((a, b) => a.day.localeCompare(b.day))
  const total = round2(rows.reduce((s, r) => s + r.total, 0))
  const body: Cell[][] = [INVOICE_HEAD, ...rows.map((r) => r.cells)]
  if (rows.length) body.push(["Total vigentes", "", "", "", "", "", "", "", "", total, "", ""])
  return { name: "Facturas emitidas", rows: body, widths: [12, 26, 8, 10, 38, 15, 28, 28, 8, 12, 11, 12], money: [9] }
}

export function expenseSheet(
  month: string,
  payables: Payable[],
  labels: { provider: (id: string) => { name: string; rfc: string } | null; site: (id: string) => string; category: (c: string) => string; method: (m: string) => string }
): { sheet: Sheet; missingUuid: number; total: number } {
  const rows: { day: string; cells: Cell[]; paid: number }[] = []
  let missingUuid = 0
  for (const b of payables)
    for (const p of b.payments) {
      if (!inMonth(p.date, month) || p.amount <= 0) continue
      const prov = b.providerId ? labels.provider(b.providerId) : null
      const ppd = b.cfdi.method === "PPD"
      const notes = [b.cfdi.uuid ? "" : "Sin factura (UUID)", b.cancelled ? "Cuenta cancelada" : ""].filter(Boolean).join(" · ")
      if (!b.cfdi.uuid) missingUuid++
      rows.push({
        day: p.date,
        paid: p.amount,
        cells: [p.date, prov?.name || b.payee, prov?.rfc ?? "", b.concept, labels.category(b.category), b.siteId ? labels.site(b.siteId) : "", labels.method(p.method), p.reference, round2(p.amount), round2(b.amount), b.cfdi.uuid, b.cfdi.method, ppd ? (p.repDone ? p.rep || "Recibido" : "Falta") : "", notes],
      })
    }
  rows.sort((a, b) => a.day.localeCompare(b.day))
  const total = round2(rows.reduce((s, r) => s + r.paid, 0))
  const body: Cell[][] = [EXPENSE_HEAD, ...rows.map((r) => r.cells)]
  if (rows.length) body.push(["Total pagado", "", "", "", "", "", "", "", total, "", "", "", "", ""])
  return { sheet: { name: "Gastos pagados", rows: body, widths: [12, 28, 15, 32, 16, 22, 14, 18, 12, 14, 38, 8, 18, 26], money: [8, 9] }, missingUuid, total }
}

/** "2026-11" → "gigafazt-contabilidad-2026-11.xlsx". */
export const fileName = (month: string) => `gigafazt-contabilidad-${month}.xlsx`
export const isMonth = (v: unknown): v is string => typeof v === "string" && /^\d{4}-(0[1-9]|1[0-2])$/.test(v)
