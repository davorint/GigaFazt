/** The accountant's monthly file on the server: the month's records from the database, built into an .xlsx. Server only. */
import { getPool } from "@/lib/db/client"
import { decodeClient } from "@/lib/clients/model"
import { decodePayable } from "@/lib/finance/payables"
import { decodeReceivable } from "@/lib/finance/receivables"
import { decodeProvider } from "@/lib/providers/model"
import cuentas from "@/messages/internal/cuentas.es.json"
import { expenseSheet, invoiceSheet, type IssuedCfdi } from "./model"
import { xlsx } from "./xlsx"

const iso = (v: unknown) => (v instanceof Date ? v.toISOString() : typeof v === "string" ? v : "")

export type MonthBook = { bytes: Uint8Array; invoices: number; expenses: number; missingUuid: number; paid: number }

export async function monthBook(month: string): Promise<MonthBook> {
  const pool = getPool()
  // A month's CFDIs: created or cancelled in it (a day of margin each side for the time zone; the sheet filters exactly).
  const [from, to] = [`${month}-01`, nextMonth(month) + "-01"]
  const cfdiRows = (
    await pool.query(
      `select f.uuid, f.serie, f.folio, f.total, f.receiver_rfc, f.status, f.created_at, f.cancelled_at, coalesce(c.data->>'name', '') as client_name
         from cfdis f left join clients c on c.id = f.client_id
        where (f.created_at >= $1::date - 1 and f.created_at < $2::date + 1) or (f.cancelled_at >= $1::date - 1 and f.cancelled_at < $2::date + 1)
        order by f.created_at`,
      [from, to]
    )
  ).rows as Record<string, unknown>[]
  const cfdis: IssuedCfdi[] = cfdiRows.map((r) => ({ uuid: String(r.uuid ?? ""), serie: String(r.serie ?? ""), folio: String(r.folio ?? ""), total: Number(r.total ?? 0), receiverRfc: String(r.receiver_rfc ?? ""), status: String(r.status ?? ""), createdAt: iso(r.created_at), cancelledAt: iso(r.cancelled_at), clientName: String(r.client_name ?? "") }))
  const data = async (table: string) => ((await pool.query(`select data from ${table} where deleted_at is null`)).rows as { data: unknown }[]).map((r) => r.data)
  const [payables, receivables, providers, clients, sites] = await Promise.all([data("payables"), data("receivables"), data("providers"), data("clients"), pool.query(`select id, data->>'name' as name from sites where deleted_at is null`)])
  const provs = new Map(providers.map(decodeProvider).flatMap((p) => (p ? [[p.id, { name: p.legalName || p.tradeName, rfc: p.rfc }] as const] : [])))
  const cls = new Map(clients.map(decodeClient).flatMap((c) => (c ? [[c.id, c] as const] : [])))
  const siteNames = new Map((sites.rows as { id: string; name: string | null }[]).map((s) => [s.id, s.name ?? ""]))
  const inv = invoiceSheet(month, cfdis, receivables.map(decodeReceivable).filter((x) => x !== null), { client: (id) => cls.get(id)?.name ?? "", rfc: (id) => cls.get(id)?.fiscal.rfc ?? "" })
  const cats = cuentas.cuentas.pagar.categories as Record<string, string>
  const methods = cuentas.cuentas.methods as Record<string, string>
  const exp = expenseSheet(month, payables.map(decodePayable).filter((x) => x !== null), { provider: (id) => provs.get(id) ?? null, site: (id) => siteNames.get(id) ?? "", category: (c) => cats[c] ?? c, method: (m) => methods[m] ?? m })
  return { bytes: xlsx([inv, exp.sheet]), invoices: Math.max(0, inv.rows.length - 2), expenses: Math.max(0, exp.sheet.rows.length - 2), missingUuid: exp.missingUuid, paid: exp.total }
}

const nextMonth = (m: string) => {
  const [y, mo] = m.split("-").map(Number)
  return mo === 12 ? `${y + 1}-01` : `${y}-${String(mo + 1).padStart(2, "0")}`
}
