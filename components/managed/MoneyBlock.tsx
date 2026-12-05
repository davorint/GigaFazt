"use client"

import Link from "next/link"
import { useSyncExternalStore } from "react"
import { SheetBlock } from "@/components/sites/SheetBlock"
import { payablesStore, receivablesStore } from "@/lib/finance/store"
import { mxn } from "@/lib/materials/catalog"
import type { ManagedSite } from "@/lib/managed/model"
import { siteMoney } from "@/lib/managed/money"
import { NOTE, type T } from "./ui"

/** The last 6 months of a managed network: charged, received, paid to its carriers and the margin (MXN with IVA). */
export function MoneyBlock({ t, s }: { t: T; s: ManagedSite }) {
  const receivables = useSyncExternalStore(receivablesStore.subscribe, receivablesStore.snapshot, receivablesStore.serverSnapshot).list
  const payables = useSyncExternalStore(payablesStore.subscribe, payablesStore.snapshot, payablesStore.serverSnapshot).list
  const now = new Date()
  const months = Array.from({ length: 6 }, (_, i) => {
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1))
    return d.toISOString().slice(0, 7)
  })
  const rows = siteMoney(s.id, receivables, payables, months)
  const any = rows.some((r) => r.billed || r.collected || r.carriersPaid)
  return (
    <SheetBlock id="dinero" title={t("money.title")}>
      <p className="text-sm text-zinc-400">{t("money.lead")}</p>
      {any ? (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="font-mono text-xs text-zinc-400">
              <tr>
                <th scope="col" className="py-1 pr-3 font-normal">{t("money.month")}</th>
                <th scope="col" className="py-1 pr-3 text-right font-normal">{t("money.billed")}</th>
                <th scope="col" className="py-1 pr-3 text-right font-normal">{t("money.collected")}</th>
                <th scope="col" className="py-1 pr-3 text-right font-normal">{t("money.carriers")}</th>
                <th scope="col" className="py-1 text-right font-normal">{t("money.margin")}</th>
              </tr>
            </thead>
            <tbody className="text-zinc-200 tabular-nums">
              {rows.map((r) => (
                <tr key={r.month} className="border-t border-white/5">
                  <th scope="row" className="py-1 pr-3 font-normal">{r.month}</th>
                  <td className="py-1 pr-3 text-right">{mxn(r.billed)}</td>
                  <td className="py-1 pr-3 text-right">{mxn(r.collected)}</td>
                  <td className="py-1 pr-3 text-right">{mxn(r.carriersPaid)}</td>
                  <td className={`py-1 text-right ${r.margin < 0 ? "text-red-300" : ""}`}>{mxn(r.margin)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className={NOTE}>{t("money.none")}</p>
      )}
      <p className="flex flex-wrap gap-3 text-xs">
        <Link prefetch={false} href="/interno/admin/cuentas-por-cobrar" className="inline-flex min-h-10 items-center underline underline-offset-4 hover:text-foreground">
          {t("money.receivables")}
        </Link>
        <Link prefetch={false} href="/interno/admin/cuentas-por-pagar" className="inline-flex min-h-10 items-center underline underline-offset-4 hover:text-foreground">
          {t("money.payables")}
        </Link>
      </p>
    </SheetBlock>
  )
}
