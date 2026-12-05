"use client"

import { useEffect, useId, useState } from "react"
import { useTranslations } from "next-intl"
import { fileName } from "@/lib/accounting/model"
import { mxn } from "@/lib/materials/catalog"
import { localToday } from "@/lib/clients/from-lead"

type Summary = { invoices: number; expenses: number; missingUuid: number; paid: number }
const lastMonth = () => {
  const [y, m] = localToday().slice(0, 7).split("-").map(Number)
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, "0")}`
}

/** /interno/admin/contabilidad (owner, 2026-12-05): pick a month (last month first), see what it holds, download the .xlsx. */
export function AccountingApp() {
  const t = useTranslations("contabilidad")
  const id = useId()
  const [month, setMonth] = useState("")
  const [sum, setSum] = useState<Summary | null>(null)
  const [state, setState] = useState<"" | "loading" | "error" | "forbidden">("")
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the phone's date decides the first month shown (not the server's)
    setMonth((m) => m || lastMonth())
  }, [])
  useEffect(() => {
    if (!month) return
    let live = true
    // eslint-disable-next-line react-hooks/set-state-in-effect -- a month chosen: its summary from the server
    setState("loading")
    fetch(`/api/interno/contabilidad?mes=${month}&resumen=1`, { cache: "no-store" })
      .then(async (r) => {
        if (!live) return
        if (r.status === 403) return setState("forbidden")
        if (!r.ok) return setState("error")
        setSum((await r.json()) as Summary)
        setState("")
      })
      .catch(() => live && setState("error"))
    return () => {
      live = false
    }
  }, [month])
  if (state === "forbidden") return <p className="mt-6 text-sm text-zinc-300">{t("noAccess")}</p>
  return (
    <div className="mt-6 grid max-w-xl gap-4">
      <div className="grid gap-1.5">
        <label htmlFor={`${id}-m`} className="font-mono text-xs text-zinc-300">
          {t("month")}
        </label>
        <input
          id={`${id}-m`}
          type="month"
          value={month}
          onChange={(e) => e.target.value && setMonth(e.target.value)}
          className="h-11 w-full max-w-xs rounded-md border border-input bg-white/[0.03] px-2.5 font-mono text-base text-foreground outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 md:text-sm [color-scheme:dark]"
        />
      </div>
      <p role="status" className="text-sm text-zinc-300">
        {state === "loading" ? t("loading") : state === "error" ? t("error") : sum ? t("summary", { invoices: sum.invoices, expenses: sum.expenses, paid: mxn(sum.paid) }) : ""}
      </p>
      {sum && sum.missingUuid > 0 && state === "" && <p className="text-sm text-amber-200">{t("missing", { n: sum.missingUuid })}</p>}
      {month && (
        <a
          href={`/api/interno/contabilidad?mes=${month}`}
          download={fileName(month)}
          className="inline-flex h-11 w-fit items-center rounded-full bg-white px-5 text-sm font-medium text-zinc-950 hover:bg-zinc-200 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
        >
          {t("download")}
        </a>
      )}
    </div>
  )
}
