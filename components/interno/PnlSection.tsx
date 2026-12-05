"use client"

import { useState } from "react"
import { useTranslations } from "next-intl"
import type { Adjustment } from "@/lib/adjustments/model"
import type { Client } from "@/lib/clients/model"
import { PAY_CATEGORIES, type Payable } from "@/lib/finance/payables"
import type { Receivable } from "@/lib/finance/receivables"
import { pnlMonths, pnlSites } from "@/lib/interno/pnl"
import { mxn } from "@/lib/materials/catalog"
import type { Payment } from "@/lib/payments/model"
import { siteLabel, type Site } from "@/lib/sites/model"

const TH = "px-3 py-2 text-left font-mono text-[0.7rem] font-normal uppercase tracking-wide text-zinc-400"
const TD = "px-3 py-2 text-right font-mono tabular-nums text-zinc-100"
const monthName = (m: string, style: "short" | "long" = "short") => {
  const [y, mo] = m.split("-").map(Number)
  return new Date(Date.UTC(y, mo - 1, 15)).toLocaleDateString("es-MX", { month: style, year: style === "short" ? "2-digit" : "numeric", timeZone: "UTC" })
}
const pct = (x: number | null) => (x === null ? "—" : `${Math.round(x * 100)} %`)
const tone = (x: number) => (x < 0 ? "text-red-300" : "text-emerald-300")

/**
 * Números → Estado de resultados (owner, 2026-12-05): each month's billed and collected income, bills paid, profit on
 * collected and margin; one month opened by expense category and by building. Amounts as recorded (IVA included).
 */
export function PnlSection({ months, clients, payments, adjustments, receivables, payables, sites }: { months: string[]; clients: Client[]; payments: Payment[]; adjustments: Adjustment[]; receivables: Receivable[]; payables: Payable[]; sites: Site[] }) {
  const t = useTranslations("numeros.pnl")
  const rows = pnlMonths(months, clients, payments, adjustments, receivables, payables)
  const [open, setOpen] = useState(months[months.length - 1])
  const month = rows.find((r) => r.month === open) ?? rows[rows.length - 1]
  const bySite = pnlSites(month.month, sites, clients, payments, adjustments, receivables, payables)
  const siteName = (id: string) => {
    const s = sites.find((x) => x.id === id)
    return s ? siteLabel(s) : t("general")
  }
  return (
    <section aria-labelledby="pnl-title" className="grid gap-3">
      <h2 id="pnl-title" className="text-base font-medium text-foreground">
        {t("title")}
      </h2>
      <p className="text-xs text-zinc-400">{t("hint")}</p>
      <div tabIndex={0} role="region" aria-label={t("title")} className="overflow-x-auto rounded-xl border border-white/10 outline-none focus-visible:ring-3 focus-visible:ring-ring/50">
        <table className="w-full min-w-[36rem] text-sm">
          <thead className="border-b border-white/10">
            <tr>
              <th className={TH}>{t("cols.month")}</th>
              <th className={`${TH} text-right`}>{t("cols.profit")}</th>
              <th className={`${TH} text-right`}>{t("cols.collected")}</th>
              <th className={`${TH} text-right`}>{t("cols.expenses")}</th>
              <th className={`${TH} text-right`}>{t("cols.billed")}</th>
              <th className={`${TH} text-right`}>{t("cols.margin")}</th>
            </tr>
          </thead>
          <tbody>
            {[...rows].reverse().map((r) => (
              <tr key={r.month} className={`border-b border-white/5 last:border-0 ${r.month === month.month ? "bg-white/[0.04]" : ""}`}>
                <td className="px-3 py-1 whitespace-nowrap">
                  <button type="button" aria-pressed={r.month === month.month} onClick={() => setOpen(r.month)} className="min-h-10 font-mono text-zinc-300 underline decoration-white/20 underline-offset-4 hover:decoration-white focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none">
                    {monthName(r.month)}
                  </button>
                </td>
                <td className={`${TD} ${tone(r.profit)}`}>{mxn(r.profit)}</td>
                <td className={TD}>{mxn(r.collected)}</td>
                <td className={TD}>{mxn(r.expenses)}</td>
                <td className={TD}>{mxn(r.billed)}</td>
                <td className={TD}>{pct(r.margin)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <h3 className="mt-2 text-sm font-medium text-zinc-100">{t("monthTitle", { month: monthName(month.month, "long") })}</h3>
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="grid content-start gap-1">
          <h4 className="font-mono text-xs text-zinc-400">{t("byCategory")}</h4>
          {month.expenses > 0 ? (
            <dl className="grid gap-1 text-sm">
              {PAY_CATEGORIES.filter((c) => month.byCategory[c]).map((c) => (
                <div key={c} className="flex justify-between gap-3 border-b border-white/5 py-1">
                  <dt className="text-zinc-300">{t(`categories.${c}`)}</dt>
                  <dd className="font-mono text-zinc-100 tabular-nums">{mxn(month.byCategory[c] ?? 0)}</dd>
                </div>
              ))}
            </dl>
          ) : (
            <p className="text-sm text-zinc-400">{t("noExpenses")}</p>
          )}
        </div>
        <div className="grid content-start gap-1">
          <h4 className="font-mono text-xs text-zinc-400">{t("bySite")}</h4>
          <ul className="grid gap-2">
            {bySite.map((s) => (
              <li key={s.id || "general"} className="grid gap-0.5 border-b border-white/5 py-1 text-sm">
                <span className="flex justify-between gap-3">
                  <span className="text-zinc-100">{s.id ? siteName(s.id) : t("general")}</span>
                  <span className={`font-mono tabular-nums ${tone(s.profit)}`}>{mxn(s.profit)}</span>
                </span>
                <span className="text-xs text-zinc-400">{t("siteLine", { billed: mxn(s.billed), collected: mxn(s.collected), expenses: mxn(s.expenses) })}</span>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </section>
  )
}
