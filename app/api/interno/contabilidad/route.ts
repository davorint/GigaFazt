import type { NextRequest } from "next/server"
import { hasDatabase } from "@/lib/db/client"
import { accessOf, json, requireInterno } from "@/lib/internal-api"
import { INTERNAL_HEADERS } from "@/lib/internal-pages"
import { fileName, isMonth } from "@/lib/accounting/model"
import { monthBook } from "@/lib/accounting/server"

/**
 * The accountant's monthly file (2026-12-05): GET ?mes=YYYY-MM downloads the .xlsx (Facturas emitidas, Gastos pagados);
 * &resumen=1 answers its counts instead. Admins and Oficina (it shows what the company pays and invoices).
 */
export async function GET(request: NextRequest) {
  const denied = await requireInterno(request)
  if (denied) return denied
  const a = await accessOf(request)
  if (!a || (!a.admin && a.role !== "oficina")) return json({ error: "forbidden" }, 403)
  if (!hasDatabase()) return json({ error: "no-database" }, 503)
  const month = request.nextUrl.searchParams.get("mes")
  if (!isMonth(month)) return json({ error: "bad-month" }, 400)
  try {
    const book = await monthBook(month)
    if (request.nextUrl.searchParams.get("resumen") === "1") return json({ ok: true, invoices: book.invoices, expenses: book.expenses, missingUuid: book.missingUuid, paid: book.paid })
    return new Response(new Uint8Array(book.bytes), {
      headers: {
        ...INTERNAL_HEADERS,
        "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="${fileName(month)}"`,
        "X-Content-Type-Options": "nosniff",
      },
    })
  } catch (e) {
    return json({ error: "server", detail: e instanceof Error ? e.message.slice(0, 160) : "error" }, 500)
  }
}
